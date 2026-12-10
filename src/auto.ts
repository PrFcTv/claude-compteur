import * as vscode from 'vscode';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFile } from 'child_process';
import { parseUsage, type AccountUsage, type UsageLine } from './core/usage';
import { estimate, type Estimate, type Reading } from './core/estimate';
import type { SessionTimeline } from './transcripts/types';

const SESSION_MS = 5 * 3_600_000;
const WEEK_MS = 7 * 86_400_000;
const KEEP_MS = 6 * WEEK_MS;
const IDLE_MS = 30 * 60_000;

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
}

interface Store {
  takenAt?: number;
  usage?: AccountUsage;
  week: Reading[];
  session: Reading[];
}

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

function unitsSince(timelines: SessionTimeline[], start: number, now: number): number {
  let total = 0;
  for (const t of timelines) {
    for (const e of t.entries) {
      if (e.timestampMs >= start && e.timestampMs <= now) total += e.total;
    }
  }
  return total;
}

/** Polls /usage and keeps the readings the estimate is learnt from. */
export class AccountTracker {
  private readonly file: string;
  private _store: Store = { week: [], session: [] };
  private _running: Promise<void> | undefined;
  private _error: string | undefined;
  private _attemptedAt = 0;

  constructor(
    storageDir: string,
    private readonly loadTimelines: () => Promise<SessionTimeline[]>,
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
    const { usage, takenAt } = this._store;
    const window = (
      line: UsageLine | undefined,
      readings: Reading[],
      manual: number | null,
    ): WindowView | undefined => {
      if (line === undefined) return undefined;
      const e = estimate(readings, manual === null ? undefined : manual / 100);
      return e === undefined ? undefined : { ...e, reset: line.reset };
    };
    const week = window(usage?.week, this._store.week, manualWeekly);
    const session = window(usage?.session, this._store.session, manualSession);
    return {
      enabled: this.enabled,
      ...(takenAt !== undefined && { takenAt }),
      ...(this._error !== undefined && { error: this._error }),
      ...(week && { week }),
      ...(session && { session }),
      ...(usage?.fable && { fable: usage.fable.percent }),
    };
  }

  private async _workedSince(since: number | undefined): Promise<boolean> {
    if (since === undefined) return true;
    return unitsSince(await this.loadTimelines(), since, Date.now()) > 0;
  }

  private async _measure(): Promise<void> {
    try {
      const output = await runUsage();
      const now = Date.now();
      const usage = parseUsage(output, now);
      if (usage === undefined) throw new Error("/usage n'a pas renvoyé les limites de l'abonnement");
      const timelines = await this.loadTimelines();
      this._load();
      const add = (list: Reading[], line: UsageLine | undefined, period: number): Reading[] => {
        const kept = list.filter((r) => now - r.at < KEEP_MS);
        if (line === undefined) return kept;
        const start = line.reset === undefined ? now - period : line.reset - period;
        kept.push({ at: now, percent: line.percent, units: unitsSince(timelines, start, now), reset: line.reset });
        return kept;
      };
      this._store = {
        takenAt: now,
        usage,
        week: add(this._store.week, usage.week, WEEK_MS),
        session: add(this._store.session, usage.session, SESSION_MS),
      };
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this._store));
      this._error = undefined;
    } catch (err) {
      this._error = err instanceof Error ? err.message.split('\n')[0] : String(err);
      console.warn('[claude-compteur] /usage failed', err);
    }
  }

  private _load(): void {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf-8')) as Store;
      if (Array.isArray(raw.week) && Array.isArray(raw.session)) this._store = raw;
    } catch {
      // first run, or unreadable: keep what we have
    }
  }
}
