import { test, expect, vi } from 'vitest';

vi.mock('vscode', () => import('./__mocks__/vscode'));

import { _test } from './statusBar';
import type { HoverCardData, RollingSnapshot } from './hoverCard';

function snapshot(used: number, limit: number | null): RollingSnapshot {
  return { windowLabel: 'x', used, limit, reference: limit ?? 1, referenceSource: limit ? 'configured' : 'default', nextResetAt: undefined };
}
function run(session: RollingSnapshot, weekly: RollingSnapshot) {
  const item = { text: '', backgroundColor: undefined as unknown, tooltip: undefined as unknown };
  const data: HoverCardData = { session, weekly, thisWindow: undefined, allSessions: [], nowMs: 0 };
  _test.update(item as never, data);
  return item;
}

test('shows both percentages once calibrated', () => {
  const item = run(snapshot(23, 100), snapshot(8, 100));
  expect(item.text).toBe('$(pulse) Claude 5h 23 % · sem. 8 %');
  expect(item.backgroundColor).toBeUndefined();
});

test('asks for calibration without limits', () => {
  expect(run(snapshot(12_000, null), snapshot(0, null)).text).toBe('$(pulse) Claude 12.0k (à activer)');
});

test('warns from 80 % and turns red from 100 %', () => {
  expect((run(snapshot(80, 100), snapshot(1, 100)).backgroundColor as { id: string }).id).toBe('statusBarItem.warningBackground');
  expect((run(snapshot(1, 100), snapshot(101, 100)).backgroundColor as { id: string }).id).toBe('statusBarItem.errorBackground');
});

test('format abbreviates large counts', () => {
  expect(_test.format(999)).toBe('999');
  expect(_test.format(1_500_000)).toBe('1.5M');
});

test('shows the VS Code share next to the account figure in automatic mode', () => {
  const item = { text: '', backgroundColor: undefined as unknown, tooltip: undefined as unknown };
  const week = { account: 79, vscode: 31, low: 31, high: 31, exact: true, basis: 'reference' as const, points: 25, reset: undefined };
  _test.update(item as never, { session: snapshot(1, null), weekly: snapshot(1, null), thisWindow: undefined, allSessions: [], nowMs: 0, auto: { enabled: true, week } });
  expect(item.text).toBe('$(pulse) Claude VS Code ≈ 31 % · compte 79 %');
});
