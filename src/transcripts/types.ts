export interface UsageRecord {
  input: number;
  output: number;
  cacheCreate: number;
  cacheRead: number;
  /** The 1-hour part of cacheCreate. */
  cacheCreate1h?: number;
  /** "claude-vscode", "cli"… from the transcript row. */
  entrypoint?: string;
  timestampMs?: number;
  /** Stable id from `message.id` — used to dedupe streamed-then-finalized rows. */
  messageId?: string;
  /** Model id from `message.model` (e.g. "claude-opus-4-7") when present. */
  model?: string;
}

export interface SessionTotals {
  sessionId: string;
  filePath: string;
  input: number;
  output: number;
  cacheCreate: number;
  cacheRead: number;
  total: number;
  lastModified: Date;
  lastTurnInput: number;
  lastTurnOutput: number;
}

export interface TimelineEntry {
  timestampMs: number;
  input: number;
  output: number;
  cacheCreate: number;
  cacheRead: number;
  total: number;
  cacheCreate1h?: number;
  messageId?: string;
  entrypoint?: string;
  /** True when the request was made by a subagent. */
  subagent?: boolean;
  /** Model id from `message.model`; undefined when the source line omitted it. */
  model?: string;
}

export interface SessionTimeline {
  sessionId: string;
  filePath: string;
  entries: TimelineEntry[];
  cumulative: SessionTotals;
}
