import { test, expect } from 'vitest';
import * as path from 'path';
import { aggregateSession, aggregateSessionTimeline } from './aggregator';
import expected from './__fixtures__/expected-totals.json';
import expectedTimeline from './__fixtures__/expected-timeline.json';

const fixturesDir = path.join(__dirname, '__fixtures__');

test('aggregates session-a totals correctly', async () => {
  const result = await aggregateSession(path.join(fixturesDir, 'session-a.jsonl'));
  const exp = expected['session-a'];
  expect(result.sessionId).toBe('session-a');
  expect(result.input).toBe(exp.input);
  expect(result.output).toBe(exp.output);
  expect(result.cacheCreate).toBe(exp.cacheCreate);
  expect(result.cacheRead).toBe(exp.cacheRead);
  expect(result.total).toBe(exp.total);
  expect(result.lastModified).toBeInstanceOf(Date);
  expect(result.lastTurnInput).toBe(exp.lastTurnInput);
  expect(result.lastTurnOutput).toBe(exp.lastTurnOutput);
});

test('aggregates session-b totals correctly (skips malformed and no-usage lines)', async () => {
  const result = await aggregateSession(path.join(fixturesDir, 'session-b.jsonl'));
  const exp = expected['session-b'];
  expect(result.sessionId).toBe('session-b');
  expect(result.input).toBe(exp.input);
  expect(result.output).toBe(exp.output);
  expect(result.cacheCreate).toBe(exp.cacheCreate);
  expect(result.cacheRead).toBe(exp.cacheRead);
  expect(result.total).toBe(exp.total);
  expect(result.lastModified).toBeInstanceOf(Date);
  expect(result.lastTurnInput).toBe(exp.lastTurnInput);
  expect(result.lastTurnOutput).toBe(exp.lastTurnOutput);
});

test('filePath in session-a result matches the input path', async () => {
  const filePath = path.join(fixturesDir, 'session-a.jsonl');
  const result = await aggregateSession(filePath);
  expect(result.filePath).toBe(filePath);
});

test('session with zero usage records returns zero last-turn fields', async () => {
  const result = await aggregateSession(path.join(fixturesDir, 'session-empty.jsonl'));
  expect(result.total).toBe(0);
  expect(result.lastTurnInput).toBe(0);
  expect(result.lastTurnOutput).toBe(0);
});

test('aggregateSessionTimeline entry count matches expected for session-a', async () => {
  const result = await aggregateSessionTimeline(path.join(fixturesDir, 'session-a.jsonl'));
  const exp = expectedTimeline['session-a'];
  expect(result.sessionId).toBe('session-a');
  expect(result.entries.length).toBe(exp.entryCount);
});

test('aggregateSessionTimeline first and last timestamps match expected for session-a', async () => {
  const result = await aggregateSessionTimeline(path.join(fixturesDir, 'session-a.jsonl'));
  const exp = expectedTimeline['session-a'];
  expect(result.entries[0].timestampMs).toBe(exp.firstTimestampMs);
  expect(result.entries[result.entries.length - 1].timestampMs).toBe(exp.lastTimestampMs);
});

test('aggregateSessionTimeline cumulative matches aggregateSession for session-a', async () => {
  const timeline = await aggregateSessionTimeline(path.join(fixturesDir, 'session-a.jsonl'));
  const totals = await aggregateSession(path.join(fixturesDir, 'session-a.jsonl'));
  expect(timeline.cumulative.input).toBe(totals.input);
  expect(timeline.cumulative.output).toBe(totals.output);
  expect(timeline.cumulative.total).toBe(totals.total);
  expect(timeline.cumulative.lastTurnInput).toBe(totals.lastTurnInput);
  expect(timeline.cumulative.lastTurnOutput).toBe(totals.lastTurnOutput);
});

test('aggregateSession dedupes by message.id, keeping each id once', async () => {
  const result = await aggregateSession(path.join(fixturesDir, 'session-dup.jsonl'));
  // 4 records, 2 unique ids → keep msg_aaa (100/50/1000/0) and msg_bbb (200/100/0/1100)
  expect(result.input).toBe(300);
  expect(result.output).toBe(150);
  expect(result.cacheCreate).toBe(1000);
  expect(result.cacheRead).toBe(1100);
  // 300 + 150*5 + 1000*1.25 + 1100*0.05 = 2355
  expect(result.total).toBe(2355);
});

test('aggregateSessionTimeline dedupes by message.id (one entry per unique id)', async () => {
  const result = await aggregateSessionTimeline(path.join(fixturesDir, 'session-dup.jsonl'));
  expect(result.entries.length).toBe(2);
  expect(result.cumulative.total).toBe(2355);
});
