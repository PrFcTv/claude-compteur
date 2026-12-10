import * as vscode from 'vscode';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFile } from 'child_process';
import { parseUsage, type AccountUsage, type UsageLine } from './core/usage';
import { estimate, bestBound, cleanMeasure, higher, type Estimate, type Learned, type Reading } from './core/estimate';
import { PUBLISHED_WEEKLY_USD, unitsPerPercent } from './core/reference';
import type { SessionTimeline } from './transcripts/types';
import { getEntrypoints } from './config/limits';

const SESSION_MS = 5 * 3_600_000;
const WEEK_MS = 7 * 86_400_000;
const KEEP_MS = 6 * WEEK_MS;
const IDLE_MS = 30 * 60_000;
const MAX_READINGS = 3000;
const PAST_WEEKS = 4;

export interface WindowView extends Estimate {
  reset: number | undefined;
}

export interface AutoView {
  enabled: boolean;
  takenAt?: number;
  error?: string;
  week?: WindowView;
  session?: WindowView;
  /** Separate weekly limit of Fable, account-wide. */
  fable?: number;
  /** Percentage points covered by the clean measure in progress. */
  measuring?: number;
}

interface Store {
  takenAt?: number;
  usage?: AccountUsage;
  week: Reading[];
  session: Reading[];
  learned: { week: Learned; session: Learned };
  /** Reading the clean measure in progress started from. */
  measure?: Reading;
  /** Best past week on this computer, computed once per window. */
  floor?: { reset: number; perPercent: number };
}

const empty = (): Store => ({ week: [], session: [], learned: { week: {}, session: {} } });

function config(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration('claudeCompteur');
}

/** The Claude Code binary shipped with the official extension, else the one on PATH. */
function claudeBinary(): string {
  const root = vscode.extensions.getExtension('anthropic.claude-code')?.extensionPath;
  const name = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const bundled = root === undefined ? undefined : path.join(root, 'resources', 'native-binary', name);
  return bundled !== undefined && fs.existsSync(bundled) ? bundled : name;
}

/**
 * Run the official `/usage` command. Claude Code authenticates itself: no
 * token is read here. It answers without calling a model.
 */
function runUsage(): Promise<string> {
  const args = ['-p', '/usage', '--no-session-persistence', '--strict-mcp-config', '--settings', '{"disableAllHooks":true}'];
  return new Promise((resolve, reject) => {
    const child = execFile(
      claudeBinary(),
      args,
      { cwd: os.tmpdir(), timeout: 60_000, windowsHide: true },
      (error, stdout) => (error === null ? resolve(stdout) : reject(error)),
    );
    child.stdin?.end();
  });
}

/** Units used from `start` to `now`: all clients, and those counted as VS Code. */
function unitsSince(timelines: SessionTimeline[], start: number, now: number): { units: number; here: number } {
  const counted = new Set(getEntrypoints());
  let units = 0;
  let here = 0;
  for (const t of timelines) {
    for (const e of t.entries) {
      if (e.timestampMs < start || e.timestampMs > now) continue;
      units += e.total;
      if (counted.size === 0 || counted.has(e.entrypoint ?? '')) here += e.total;
    }
  }
  return { units, here };
}

/** Published value of 1 % of the week, overridable in the settings; 0 turns it off. */
function publishedReference(): Learned['reference'] {
  const usd = (key: string, fallback: number): number => config().get<number>(`reference.${key}`) ?? fallback;
  const mid = usd('weeklyUsd', PUBLISHED_WEEKLY_USD.mid);
  if (mid <= 0) return undefined;
  return {
    min: unitsPerPercent(usd('weeklyUsdMin', PUBLISHED_WEEKLY_USD.min)),
    mid: unitsPerPercent(mid),
    max: unitsPerPercent(usd('weeklyUsdMax', PUBLISHED_WEEKLY_USD.max)),
  };
}

/**
 * The most a past week held on this computer: the quota is at least that big
 * (unless extra usage was paid for).
 */
function pastWeeksFloor(timelines: SessionTimeline[], reset: number): number {
  let best = 0;
  for (let k = 1; k <= PAST_WEEKS; k++) {
    const end = reset - k * WEEK_MS;
    best = Math.max(best, unitsSince(timelines, end - WEEK_MS, end).units);
  }
  return best / 100;
}

/** Polls /usage and keeps the readings the estimate is learnt from. */
export class AccountTracker {
  private readonly file: string;
  private _store: Store = empty();
  private _running: Promise<void> | undefined;
  private _error: string | undefined;
  private _attemptedAt = 0;

  constructor(
    storageDir: string,
    private readonly loadTimelines: (sinceMs?: number) => Promise<SessionTimeline[]>,
  ) {
    this.file = path.join(storageDir, 'readings.json');
    this._load();
  }

  get enabled(): boolean {
    return config().get<boolean>('auto.enabled') === true;
  }

  /** Reset times last reported by /usage: they anchor the windows. */
  anchors(): { session: number | undefined; weekly: number | undefined } {
    return { session: this._store.usage?.session?.reset, weekly: this._store.usage?.week.reset };
  }

  /** Poll when due: every few minutes while working here, rarely otherwise. */
  async poll(force = false): Promise<boolean> {
    if (!this.enabled) return false;
    if (this._running !== undefined) {
      await this._running;
      return true;
    }
    this._load(); // another window may have polled
    const now = Date.now();
    // Counting attempts too keeps a failing command from being retried every tick.
    const age = now - Math.max(this._store.takenAt ?? 0, this._attemptedAt);
    const minAge = Math.max(2, config().get<number>('auto.intervalMinutes') ?? 5) * 60_000;
    if (!force && age < minAge) return false;
    const resetPassed = (this._store.usage?.week.reset ?? Infinity) < now;
    if (!force && !resetPassed && age < IDLE_MS && !(await this._workedSince(this._store.takenAt))) return false;

    this._attemptedAt = now;
    this._running = this._measure().finally(() => {
      this._running = undefined;
    });
    await this._running;
    return true;
  }

  view(manualWeekly: number | null, manualSession: number | null): AutoView {
    const { usage, takenAt, learned, measure } = this._store;
    const window = (
      line: UsageLine | undefined,
      readings: Reading[],
      known: Learned,
      manual: number | null,
    ): WindowView | undefined => {
      const last = readings[readings.length - 1];
      if (line === undefined || last === undefined) return undefined;
      const e = estimate(last, { ...known, ...(manual !== null && { manual: manual / 100 }) });
      return { ...e, reset: line.reset };
    };
    const reference = publishedReference();
    const floor = this._store.floor;
    const known: Learned = {
      ...learned.week,
      ...(reference && { reference }),
      ...(floor && floor.reset === usage?.week.reset && { floor: floor.perPercent }),
    };
    const week = window(usage?.week, this._store.week, known, manualWeekly);
    const session = window(usage?.session, this._store.session, learned.session, manualSession);
    return {
      enabled: this.enabled,
      ...(takenAt !== undefined && { takenAt }),
      ...(this._error !== undefined && { error: this._error }),
      ...(week && { week }),
      ...(session && { session }),
      ...(usage?.fable && { fable: usage.fable.percent }),
      ...(measure && week && { measuring: Math.max(0, week.account - measure.percent) }),
    };
  }

  /** The user is about to use the account on this computer only. */
  async startMeasure(): Promise<boolean> {
    await this.poll(true);
    const last = this._store.week[this._store.week.length - 1];
    if (this._error !== undefined || last === undefined) return false;
    this._store.measure = last;
    this._save();
    return true;
  }

  /** Points covered, or undefined when the measure could not be used. */
  async stopMeasure(): Promise<{ points: number; usable: boolean }> {
    await this.poll(true);
    const from = this._store.measure;
    const to = this._store.week[this._store.week.length - 1];
    if (from === undefined || to === undefined) return { points: 0, usable: false };
    const measured = cleanMeasure(from, to);
    const points = to.percent - from.percent;
    if (measured === undefined) return { points, usable: false };
    this._store.learned.week.clean = measured;
    delete this._store.measure;
    this._save();
    return { points, usable: true };
  }

  cancelMeasure(): void {
    this._load();
    delete this._store.measure;
    this._save();
  }

  private async _workedSince(since: number | undefined): Promise<boolean> {
    if (since === undefined) return true;
    return unitsSince(await this.loadTimelines(), since, Date.now()).units > 0;
  }

  private async _measure(): Promise<void> {
    try {
      const output = await runUsage();
      const now = Date.now();
      const usage = parseUsage(output, now);
      if (usage === undefined) throw new Error("/usage n'a pas renvoyé les limites de l'abonnement");
      const timelines = await this.loadTimelines();
      this._load();
      const learned = this._store.learned;
      const add = (list: Reading[], known: Learned, line: UsageLine | undefined, period: number): Reading[] => {
        const kept = list.filter((r) => now - r.at < KEEP_MS);
        if (line === undefined) return kept;
        const start = line.reset === undefined ? now - period : line.reset - period;
        const reading = { at: now, percent: line.percent, ...unitsSince(timelines, start, now), reset: line.reset };
        known.auto = higher(known.auto, bestBound(kept, reading));
        const last = kept[kept.length - 1];
        // An unchanged reading adds nothing but file size.
        if (last !== undefined && last.percent === reading.percent && last.units === reading.units) kept.pop();
        kept.push(reading);
        return kept.slice(-MAX_READINGS);
      };
      const week = add(this._store.week, learned.week, usage.week, WEEK_MS);
      const session = add(this._store.session, learned.session, usage.session, SESSION_MS);
      const measure = this._store.measure;
      let floor = this._store.floor;
      const reset = usage.week.reset;
      if (reset !== undefined && floor?.reset !== reset) {
        const history = await this.loadTimelines(reset - (PAST_WEEKS + 1) * WEEK_MS);
        floor = { reset, perPercent: pastWeeksFloor(history, reset) };
      }
      this._store = {
        takenAt: now, usage, week, session, learned,
        ...(measure && { measure }),
        ...(floor && { floor }),
      };
      // A measure cannot span a reset.
      const latest = week[week.length - 1];
      if (measure !== undefined && latest !== undefined && latest.percent < measure.percent) delete this._store.measure;
      this._save();
      this._error = undefined;
    } catch (err) {
      this._error = err instanceof Error ? err.message.split('\n')[0] : String(err);
      console.warn('[claude-compteur] /usage failed', err);
    }
  }

  private _save(): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this._store));
  }

  private _load(): void {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf-8')) as Store;
      if (Array.isArray(raw.week) && Array.isArray(raw.session) && raw.learned) this._store = raw;
    } catch {
      // first run, or unreadable: keep what we have
    }
  }
}
