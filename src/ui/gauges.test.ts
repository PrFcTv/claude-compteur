import { test, expect } from 'vitest';
import { gaugesHtml } from './gauges';
import type { HoverCardData, RollingSnapshot } from './hoverCard';

const snap: RollingSnapshot = { windowLabel: 'x', used: 1000, limit: null, reference: 1, referenceSource: 'default', nextResetAt: undefined };
const data = (auto: HoverCardData['auto']): HoverCardData => ({ session: snap, weekly: snap, thisWindow: undefined, allSessions: [], nowMs: 0, auto });
const week = { account: 79, vscode: 79, low: 79, high: 79, exact: false, basis: 'bound' as const, points: 0, reset: 3_600_000 };

test('offers one-click activation while automatic tracking is off', () => {
  const html = gaugesHtml(data({ enabled: false }));
  expect(html).toContain('command:claudeCompteur.activate');
  expect(html).not.toContain('Compte entier');
});

test('shows an upper bound until something was measured', () => {
  const html = gaugesHtml(data({ enabled: true, week }));
  expect(html).toContain('≤ 79 %');
  expect(html).not.toContain('Hors de ce VS Code');
  expect(html).not.toContain('measureStart');
});

test('splits the account between here and elsewhere once measured', () => {
  const html = gaugesHtml(data({ enabled: true, week: { ...week, vscode: 31, low: 26, high: 36, exact: true, basis: 'reference', points: 25 } }));
  expect(html).toContain('≈ 31 %');
  expect(html).toContain('≈ 48 %');
  expect(html).toContain('26 à 36 %');
  expect(html).toContain('mesures publiées');
  expect(html).not.toContain('5 heures');
});

test('escapes the error message', () => {
  expect(gaugesHtml(data({ enabled: true, error: '<x>' }))).toContain('&lt;x&gt;');
});

test('shows the progress of a clean measure', () => {
  const html = gaugesHtml(data({ enabled: true, week, measuring: 4 }));
  expect(html).toContain('+4 points');
  expect(html).toContain('command:claudeCompteur.measureStop');
});
