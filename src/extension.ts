import * as vscode from 'vscode';
import * as path from 'path';
import { TranscriptWatcher } from './transcripts/watcher';
import { pathToProjectSlug } from './transcripts/slug';
import { createStatusBar } from './ui/statusBar';
import { UsageSidebarProvider, UsagePanel, PANEL_TYPE } from './ui/sidebarView';
import { runCalibration } from './ui/calibrate';
import { AccountTracker } from './auto';
import { sessionSpan, weeklySpan } from './core/windows';
import { summarize, buildTips } from './core/tips';
import { getThresholds } from './config/thresholds';
import {
  getLimits,
  getResetAnchors,
  getEntrypoints,
  resolveReference,
  DEFAULT_REFERENCE_SESSION_TOKENS,
  DEFAULT_REFERENCE_WEEKLY_TOKENS,
} from './config/limits';
import { getRefreshIntervalSeconds } from './config/refresh';
import { getNudgeConfig, addSuppressedSession } from './config/nudge';
import { getUnconfiguredBarStyle } from './config/barStyle';
import { maybeNudge, makeWorkspaceStateNudgeState } from './ui/nudge';
import { listAllSessions, tokensInWindow, nextResetAt } from './transcripts/rolling';
import { defaultProjectsDir } from './transcripts/paths';
import { computeBurnRate, projectExhaustMs } from './ui/burnRate';
import { computeModelMix } from './ui/modelMix';
import type { HoverCardData, RollingDetail, RollingSnapshot, SessionListItem } from './ui/hoverCard';
import type { Sample } from './ui/svg';
import type { SessionTotals, SessionTimeline } from './transcripts/types';

let watcher: TranscriptWatcher | undefined;

/** Last segments of the project slug, enough to recognise the folder. */
function deriveLabel(filePath: string): string {
  return path.basename(path.dirname(filePath)).split('-').filter(Boolean).slice(-2).join('-');
}

/**
 * Bucket the per-entry token totals across [nowMs - windowMs, nowMs] into
 * `bucketCount` evenly-spaced bins, oldest-first. Each bin holds the sum of
 * `entry.total` for entries that landed in its time slice.
 *
 * Used as the raw input for the heatmap / sparkline / dual-band renderers.
 */
function bucketTokensInWindow(
  timelines: SessionTimeline[],
  windowMs: number,
  bucketCount: number,
  nowMs: number,
): number[] {
  const bucketMs = Math.max(1, windowMs / bucketCount);
  const windowStart = nowMs - windowMs;
  const buckets = new Array<number>(bucketCount).fill(0);
  for (const t of timelines) {
    for (const e of t.entries) {
      if (e.timestampMs < windowStart || e.timestampMs > nowMs) continue;
      const idx = Math.min(
        bucketCount - 1,
        Math.floor((e.timestampMs - windowStart) / bucketMs),
      );
      buckets[idx] += e.total;
    }
  }
  return buckets;
}

/**
 * Convert a delta-per-bucket array into a cumulative-sample series.
 * If every bucket is zero, returns [] so the sparkline renderer can draw
 * a flat baseline.
 */
function bucketsToCumulativeSamples(
  buckets: number[],
  windowMs: number,
  nowMs: number,
): Sample[] {
  const bucketMs = windowMs / buckets.length;
  const windowStart = nowMs - windowMs;
  let any = false;
  let running = 0;
  const samples = buckets.map((delta, i) => {
    if (delta > 0) any = true;
    running += delta;
    return {
      tMs: windowStart + i * bucketMs,
      cumulative: running,
    };
  });
  return any ? samples : [];
}

/**
 * Build a 60-point per-minute sparkline of running cumulative tokens
 * consumed within the last hour, summed across all timelines.
 *
 * Each Sample.cumulative is the total tokens charged from the start of the
 * window up to and including that minute bucket — so the line climbs as the
 * hour progresses and stays at its max once activity stops, giving a real
 * "tokens consumed this hour" trend rather than a sparse delta histogram.
 *
 * Returns [] when no entries in the window.
 */
function buildSparkline(timelines: SessionTimeline[], nowMs: number): Sample[] {
  const WINDOW_MS = 60 * 60 * 1000;
  const BUCKETS = 60;
  return bucketsToCumulativeSamples(
    bucketTokensInWindow(timelines, WINDOW_MS, BUCKETS, nowMs),
    WINDOW_MS,
    nowMs,
  );
}

/**
 * Compute the per-window detail used by the no-limit fallback renderers:
 *
 *  - `buckets`: oldest-first bucketed token totals for the heatmap tiles.
 *  - `samples`: same buckets reduced to a cumulative-over-time series for
 *    the sparkline.
 *  - `intensity`: latest non-empty bucket's value relative to the peak
 *    bucket in the window, clamped to [0, 1]. ~1 means the most recent
 *    activity was as heavy as the heaviest moment in the window.
 *  - `saturation`: fraction of the window covered by activity, computed as
 *    `(nowMs - oldestEntryInWindow) / windowMs`. Approaches 1 as the
 *    rolling window fills up with entries.
 */
function buildWindowDetail(
  timelines: SessionTimeline[],
  windowMs: number,
  bucketCount: number,
  nowMs: number,
): RollingDetail {
  const buckets = bucketTokensInWindow(timelines, windowMs, bucketCount, nowMs);
  const samples = bucketsToCumulativeSamples(buckets, windowMs, nowMs);

  const peak = Math.max(...buckets, 0);

  // intensity = latest bucket with activity, divided by peak.
  let lastWithActivity = 0;
  for (let i = buckets.length - 1; i >= 0; i--) {
    if (buckets[i] > 0) {
      lastWithActivity = buckets[i];
      break;
    }
  }
  const intensity = peak > 0 ? Math.min(1, lastWithActivity / peak) : 0;

  // saturation = (now - oldestEntryInWindow) / windowMs
  const windowStart = nowMs - windowMs;
  let oldest: number | undefined;
  for (const t of timelines) {
    for (const e of t.entries) {
      if (e.timestampMs < windowStart || e.timestampMs > nowMs) continue;
      if (oldest === undefined || e.timestampMs < oldest) oldest = e.timestampMs;
    }
  }
  const saturation = oldest === undefined
    ? 0
    : Math.min(1, Math.max(0, (nowMs - oldest) / windowMs));

  return { samples, buckets, intensity, saturation };
}

export function activate(context: vscode.ExtensionContext): void {
  watcher = new TranscriptWatcher();

  const projectsDir = defaultProjectsDir();
  let latestScopedTotals: SessionTotals | undefined;

  function loadTimelines(
    entrypoints = getEntrypoints(),
    sinceMs = Date.now() - getLimits().weeklyWindowDays * 86_400_000 - 86_400_000,
  ): Promise<SessionTimeline[]> {
    return listAllSessions(projectsDir, {
      entrypoints,
      sinceMs,
    });
  }
  const tracker = new AccountTracker(context.globalStorageUri.fsPath, (sinceMs) => loadTimelines([], sinceMs));

  async function buildHoverData(): Promise<HoverCardData> {
    const now = Date.now();
    const limits = getLimits();
    const sessionPeriod = limits.sessionWindowHours * 3_600_000;
    const weeklyPeriod = limits.weeklyWindowDays * 86_400_000;
    const timelines = await loadTimelines();
    const manual = getResetAnchors();
    const account = tracker.enabled ? tracker.anchors() : { session: undefined, weekly: undefined };
    const anchors = { session: account.session ?? manual.session, weekly: account.weekly ?? manual.weekly };
    const stamps = timelines.flatMap((t) => t.entries.map((e) => e.timestampMs)).sort((a, b) => a - b);
    const sessionWindow = sessionSpan(stamps, anchors.session, sessionPeriod, now);
    const weeklyWindow = weeklySpan(anchors.weekly, weeklyPeriod, now);
    // Everything below works on "the last N ms": express both windows that way.
    const sessionMs = now - sessionWindow.start;
    const weeklyMs = now - weeklyWindow.start;

    const allSessions: SessionListItem[] = timelines
      .map((t) => ({
        sessionId: t.sessionId,
        label: deriveLabel(t.filePath),
        total: t.cumulative.total,
        lastActivityMs:
          t.entries.length > 0 ? t.entries[t.entries.length - 1].timestampMs : 0,
      }))
      .sort((a, b) => b.lastActivityMs - a.lastActivityMs)
      .slice(0, 5);

    // Bucket counts tuned for tile readability at the sidebar's 220px width:
    //   Session (5h)  → 20 tiles (15min each, ~11px wide)
    //   Weekly (7d)   → 7  tiles (1 day each,  ~31px wide)
    const sessionBuckets = Math.max(1, limits.sessionWindowHours * 4);
    const weeklyBuckets = Math.max(1, limits.weeklyWindowDays);

    const sessionRef = resolveReference(limits.sessionTokens, DEFAULT_REFERENCE_SESSION_TOKENS);
    const weeklyRef = resolveReference(limits.weeklyTokens, DEFAULT_REFERENCE_WEEKLY_TOKENS);

    const burn = computeBurnRate(timelines, now);

    const sessionUsed = tokensInWindow(timelines, sessionMs, now);
    const weeklyUsed = tokensInWindow(timelines, weeklyMs, now);

    const session: RollingSnapshot = {
      windowLabel: `5 heures`,
      used: sessionUsed,
      limit: limits.sessionTokens,
      reference: sessionRef.value,
      referenceSource: sessionRef.source,
      nextResetAt: sessionWindow.reset,
      detail: buildWindowDetail(timelines, sessionMs, sessionBuckets, now),
      tokensPerMin: burn.tokensPerMin,
      projectedExhaustMs: projectExhaustMs(sessionUsed, sessionRef.value, burn.tokensPerMin),
      modelMix: computeModelMix(timelines, sessionMs, now),
    };

    const weekly: RollingSnapshot = {
      windowLabel: `Semaine`,
      used: weeklyUsed,
      limit: limits.weeklyTokens,
      reference: weeklyRef.value,
      referenceSource: weeklyRef.source,
      nextResetAt: weeklyWindow.reset ?? nextResetAt(timelines, weeklyMs, now),
      detail: buildWindowDetail(timelines, weeklyMs, weeklyBuckets, now),
      tokensPerMin: burn.tokensPerMin,
      projectedExhaustMs: projectExhaustMs(weeklyUsed, weeklyRef.value, burn.tokensPerMin),
      modelMix: computeModelMix(timelines, weeklyMs, now),
    };

    return {
      nowMs: now,
      session,
      weekly,
      thisWindow: latestScopedTotals,
      allSessions,
      sparkline: buildSparkline(timelines, now),
      barStyle: getUnconfiguredBarStyle(),
      auto: tracker.view(limits.weeklyTokens, limits.sessionTokens),
      tips: buildTips(summarize(timelines, weeklyMs, now)),
    };
  }

  // Synchronous getter that returns latest cached data for the status bar tooltip.
  // We maintain a cached snapshot and refresh it on each watcher change.
  let cachedHoverData: HoverCardData = {
    nowMs: Date.now(),
    session: {
      windowLabel: '5 heures',
      used: 0,
      limit: null,
      reference: DEFAULT_REFERENCE_SESSION_TOKENS,
      referenceSource: 'default',
      nextResetAt: undefined,
    },
    weekly: {
      windowLabel: 'Semaine',
      used: 0,
      limit: null,
      reference: DEFAULT_REFERENCE_WEEKLY_TOKENS,
      referenceSource: 'default',
      nextResetAt: undefined,
    },
    thisWindow: undefined,
    allSessions: [],
  };

  function getHoverData(): HoverCardData {
    return cachedHoverData;
  }

  const statusBar = createStatusBar(context, getHoverData);
  const sidebar = new UsageSidebarProvider(context.extensionUri, watcher, getHoverData);
  const panel = new UsagePanel(context.extensionUri, getHoverData);

  function render(): void {
    statusBar.refresh();
    sidebar.refresh();
    panel.refresh();
  }

  // Builds run one at a time: reading transcripts can outlast the refresh tick.
  let queue: Promise<unknown> = Promise.resolve();
  function reload(): Promise<HoverCardData> {
    const next = queue.then(async () => {
      cachedHoverData = await buildHoverData();
      render();
      return cachedHoverData;
    });
    queue = next.catch((err) => console.warn('[claude-compteur] refresh failed', err));
    return next;
  }

  async function poll(force = false): Promise<void> {
    if (await tracker.poll(force)) await reload();
  }
  async function setAuto(enabled: boolean): Promise<void> {
    await vscode.workspace
      .getConfiguration('claudeCompteur')
      .update('auto.enabled', enabled, vscode.ConfigurationTarget.Global);
    await reload();
    await poll(true);
  }

  const say = (message: string): void => {
    void vscode.window.showInformationMessage(`Claude Compteur : ${message}`);
  };
  async function startMeasure(): Promise<void> {
    const go = await vscode.window.showInformationMessage(
      "Mesure propre : jusqu'à « Terminer », n'utilisez Claude que dans le VS Code de ce PC (ni claude.ai, ni mobile, ni autre machine). Visez 10 points de plus.",
      { modal: true },
      'Démarrer',
    );
    if (go !== 'Démarrer') return;
    if (!(await tracker.startMeasure())) say('impossible de lire /usage, mesure non démarrée.');
    await reload();
  }
  async function stopMeasure(): Promise<void> {
    const { points, usable } = await tracker.stopMeasure();
    say(
      usable
        ? `mesure enregistrée sur ${points} points. L'usage hors VS Code n'a plus d'effet sur votre part.`
        : `seulement ${points} point(s) : continuez, il en faut au moins 3 (10 pour être précis).`,
    );
    await reload();
  }

  context.subscriptions.push(
    vscode.commands.registerCommand('claudeCompteur.measureStart', () => startMeasure()),
    vscode.commands.registerCommand('claudeCompteur.measureStop', () => stopMeasure()),
    vscode.commands.registerCommand('claudeCompteur.measureCancel', async () => {
      tracker.cancelMeasure();
      await reload();
    }),
    vscode.commands.registerCommand('claudeCompteur.activate', () => setAuto(true)),
    vscode.commands.registerCommand('claudeCompteur.deactivate', () => setAuto(false)),
    vscode.commands.registerCommand('claudeCompteur.refresh', () => poll(true)),
    vscode.window.registerWebviewViewProvider('claudeCompteur.view', sidebar),
    vscode.window.registerWebviewPanelSerializer(PANEL_TYPE, panel),
    vscode.commands.registerCommand('claudeCompteur.openPanel', () => panel.open()),
    vscode.commands.registerCommand('claudeCompteur.calibrate', () => runCalibration(reload)),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('claudeCompteur')) void reload().catch(() => undefined);
    }),
  );

  const folder = vscode.workspace.workspaceFolders?.[0];
  const projectSlug = folder ? pathToProjectSlug(folder.uri.fsPath) : undefined;

  // Periodic tick has three jobs, all guarding against the same failure
  // mode: a silent fs.watch death (Windows buffer overflow, AV/indexer
  // contention, network share hiccups). When the watcher dies it stops
  // emitting 'change', and since the status bar is wired only to 'change',
  // its text freezes. So the timer:
  //   1. revives the watcher if it's closed,
  //   2. forces a rescan that re-emits 'change' (status bar gets fresh totals),
  //   3. rebuilds the sidebar's cached hover data.
  const refreshMs = getRefreshIntervalSeconds() * 1000;
  async function refreshTick(): Promise<void> {
    try {
      const w = watcher;
      if (w !== undefined) {
        if (w.closed) {
          console.warn('[claude-compteur] watcher had stopped — restarting');
          await w.start(undefined, projectSlug);
        } else {
          await w.rescanNow();
        }
      }
      await reload();
      await poll();
    } catch (err) {
      console.warn('[claude-compteur] refresh tick failed', err);
    }
  }
  const refreshTimer = setInterval(() => {
    void refreshTick();
  }, refreshMs);
  context.subscriptions.push({ dispose: () => clearInterval(refreshTimer) });

  // Fire one build immediately so the first sidebar paint has real data
  // (including the sparkline) instead of waiting for the first refresh tick.
  void reload()
    .then(() => poll())
    .catch(() => undefined);

  watcher.on('error', (err) => console.warn('[claude-compteur] watcher error', err));

  void watcher.start(undefined, projectSlug);

  const nudgeState = makeWorkspaceStateNudgeState(context.workspaceState);
  const showInfo = vscode.window.showInformationMessage.bind(vscode.window) as (
    msg: string,
    ...actions: string[]
  ) => Thenable<string | undefined>;

  watcher.on('change', (totals: SessionTotals) => {
    latestScopedTotals = totals;

    void reload().catch(() => undefined);

    maybeNudge({
      totals,
      thresholds: getThresholds(),
      config: getNudgeConfig(),
      state: nudgeState,
      workspaceName: vscode.workspace.workspaceFolders?.[0]?.name,
      showInfo,
      onSnooze: addSuppressedSession,
    });
  });
}

export function deactivate(): void {
  watcher?.stop();
  watcher = undefined;
}

// Exported for unit testing only.
export const _test = {
  buildSparkline,
  bucketTokensInWindow,
  buildWindowDetail,
};
