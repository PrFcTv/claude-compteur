import { test, expect, beforeEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { listAllSessions } from './rolling';
import { clearAggregationCache } from './aggregator';

function line(id: string, output: number, entrypoint = 'claude-vscode'): string {
  return JSON.stringify({
    type: 'assistant',
    timestamp: new Date().toISOString(),
    entrypoint,
    message: { id, model: 'claude-opus-5-5', usage: { input_tokens: 10, output_tokens: output } },
  });
}

let root: string;
beforeEach(() => {
  clearAggregationCache();
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-'));
  fs.mkdirSync(path.join(root, 'proj', 'sess', 'subagents'), { recursive: true });
});
const write = (rel: string, lines: string[]): void =>
  fs.writeFileSync(path.join(root, rel), lines.join('\n') + '\n');

const ids = async (opts?: Parameters<typeof listAllSessions>[1]): Promise<string[]> =>
  (await listAllSessions(root, opts)).flatMap((t) => t.entries.map((e) => e.messageId as string)).sort();

test('reads subagent transcripts nested under a session', async () => {
  write('proj/sess.jsonl', [line('a', 1)]);
  write('proj/sess/subagents/agent-1.jsonl', [line('b', 1)]);
  expect(await ids()).toEqual(['a', 'b']);
});

test('a message copied into a resumed session is counted once', async () => {
  write('proj/one.jsonl', [line('a', 1)]);
  write('proj/two.jsonl', [line('a', 1), line('b', 1)]);
  expect(await ids()).toEqual(['a', 'b']);
});

test('streamed rows of one message keep the final output count', async () => {
  write('proj/one.jsonl', [line('a', 3), line('a', 700)]);
  const [t] = await listAllSessions(root);
  expect(t.entries).toHaveLength(1);
  expect(t.entries[0].output).toBe(700);
  expect(t.cumulative.output).toBe(700);
});

test('keeps only the requested entrypoints; an empty list keeps all', async () => {
  write('proj/one.jsonl', [line('a', 1), line('b', 1, 'cli')]);
  expect(await ids({ entrypoints: ['claude-vscode'] })).toEqual(['a']);
  expect(await ids({ entrypoints: [] })).toEqual(['a', 'b']);
});

test('skips files not modified since the cutoff', async () => {
  write('proj/old.jsonl', [line('a', 1)]);
  const past = new Date(Date.now() - 30 * 86_400_000);
  fs.utimesSync(path.join(root, 'proj', 'old.jsonl'), past, past);
  write('proj/new.jsonl', [line('b', 1)]);
  expect(await ids({ sinceMs: Date.now() - 8 * 86_400_000 })).toEqual(['b']);
});
