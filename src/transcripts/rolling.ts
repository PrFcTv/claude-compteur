import * as fs from 'fs';
import * as path from 'path';
import { aggregateSessionTimeline } from './aggregator';
import type { SessionTimeline, TimelineEntry } from './types';

export interface ListOptions {
  /** Keep only requests from these entrypoints; empty or absent keeps all. */
  entrypoints?: string[];
  /** Skip files not modified since this time. */
  sinceMs?: number;
}

async function jsonlFiles(dir: string): Promise<string[]> {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const found: string[] = [];
  for (const entry of entries) {
    if (entry.isSymbolicLink() || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await jsonlFiles(full)));
    else if (entry.isFile() && entry.name.endsWith('.jsonl')) found.push(full);
  }
  return found;
}

/**
 * One SessionTimeline per session under <projectsDir>/<slug>/, subagent
 * transcripts included. A request copied into several files (resumed
 * sessions) is counted once.
 */
export async function listAllSessions(
  projectsDir: string,
  options: ListOptions = {},
): Promise<SessionTimeline[]> {
  const { entrypoints = [], sinceMs } = options;
  const wanted = new Set(entrypoints);
  const seen = new Set<string>();
  const sessions = new Map<string, SessionTimeline>();

  for (const file of (await jsonlFiles(projectsDir)).sort()) {
    const parts = path.relative(projectsDir, file).split(path.sep);
    if (parts.length < 2) continue;
    const [slug, second] = parts;
    const sessionId = second.replace(/\.jsonl$/, '');
    const subagent = parts.length > 2;

    let timeline: SessionTimeline;
    try {
      if (sinceMs !== undefined && (await fs.promises.stat(file)).mtimeMs < sinceMs) continue;
      timeline = await aggregateSessionTimeline(file);
    } catch {
      continue; // deleted meanwhile or unreadable
    }

    const kept: TimelineEntry[] = [];
    for (const e of timeline.entries) {
      if (wanted.size > 0 && !wanted.has(e.entrypoint ?? '')) continue;
      if (e.messageId !== undefined) {
        if (seen.has(e.messageId)) continue;
        seen.add(e.messageId);
      }
      kept.push(subagent ? { ...e, subagent: true } : e);
    }
    if (kept.length === 0) continue;

    const key = `${slug}/${sessionId}`;
    let session = sessions.get(key);
    if (session === undefined) {
      const filePath = path.join(projectsDir, slug, `${sessionId}.jsonl`);
      session = {
        sessionId,
        filePath,
        entries: [],
        cumulative: {
          sessionId, filePath, input: 0, output: 0, cacheCreate: 0, cacheRead: 0, total: 0,
          lastModified: timeline.cumulative.lastModified, lastTurnInput: 0, lastTurnOutput: 0,
        },
      };
      sessions.set(key, session);
    }
    for (const e of kept) {
      session.entries.push(e);
      session.cumulative.input += e.input;
      session.cumulative.output += e.output;
      session.cumulative.cacheCreate += e.cacheCreate;
      session.cumulative.cacheRead += e.cacheRead;
      session.cumulative.total += e.total;
    }
  }

  for (const s of sessions.values()) s.entries.sort((x, y) => x.timestampMs - y.timestampMs);
  return [...sessions.values()];
}

/**
 * Sum entry.total for every TimelineEntry across all timelines where
 * the entry falls within [nowMs - windowMs, nowMs].
 */
export function tokensInWindow(
  timelines: SessionTimeline[],
  windowMs: number,
  nowMs: number,
): number {
  let total = 0;
  for (const timeline of timelines) {
    for (const entry of timeline.entries) {
      const age = nowMs - entry.timestampMs;
      if (age >= 0 && age <= windowMs) {
        total += entry.total;
      }
    }
  }
  return total;
}

/**
 * Return the moment the oldest in-window entry will fall out of the window,
 * or undefined if no entries are currently in the window.
 */
export function nextResetAt(
  timelines: SessionTimeline[],
  windowMs: number,
  nowMs: number,
): number | undefined {
  let oldest: number | undefined;

  for (const timeline of timelines) {
    for (const entry of timeline.entries) {
      const age = nowMs - entry.timestampMs;
      if (age >= 0 && age <= windowMs) {
        if (oldest === undefined || entry.timestampMs < oldest) {
          oldest = entry.timestampMs;
        }
      }
    }
  }

  if (oldest === undefined) return undefined;
  return oldest + windowMs;
}
