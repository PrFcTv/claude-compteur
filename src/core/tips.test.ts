import { test, expect } from 'vitest';
import { buildTips, summarize } from './tips';
import type { SessionTimeline, TimelineEntry } from '../transcripts/types';

function entry(over: Partial<TimelineEntry>): TimelineEntry {
  return { timestampMs: 1000, input: 0, output: 0, cacheCreate: 0, cacheCreate1h: 0, cacheRead: 0, total: 0, ...over };
}
function timeline(filePath: string, entries: TimelineEntry[]): SessionTimeline {
  return { sessionId: 's', filePath, entries, cumulative: undefined as never };
}

test('summarize computes shares inside the window only', () => {
  const s = summarize(
    [
      timeline('/p/a.jsonl', [entry({ total: 300, cacheRead: 4000, model: 'claude-opus-5-5' })]),
      timeline('/p/b.jsonl', [entry({ total: 100, model: 'claude-sonnet-5-5', subagent: true })]),
      timeline('/p/old.jsonl', [entry({ total: 999, timestampMs: 1 })]),
    ],
    1500,
    2000,
  );
  expect(s.requests).toBe(2);
  expect(s.opusShare).toBeCloseTo(0.75);
  expect(s.subagentShare).toBeCloseTo(0.25);
  expect(s.avgContext).toBe(2000);
});

test('tips name the biggest levers first and stay at three', () => {
  const tips = buildTips({ requests: 10, opusShare: 0.8, cacheReadShare: 0.6, subagentShare: 0.5, avgContext: 200_000 });
  expect(tips).toHaveLength(3);
  expect(tips[0]).toContain('/clear');
  expect(tips[1]).toContain('Sonnet');
});

test('no tips without data', () => {
  expect(buildTips({ requests: 0, opusShare: 0, cacheReadShare: 0, subagentShare: 0, avgContext: 0 })).toEqual([]);
});
