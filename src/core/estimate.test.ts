import { test, expect } from 'vitest';
import { bestBound, cleanMeasure, higher, estimate, type Reading } from './estimate';

const H = 3_600_000;
const RESET = 1000 * H;
const r = (percent: number, units: number, here = units, reset = RESET): Reading => ({ at: 0, percent, units, here, reset });

test('the start of the window already gives a bound', () => {
  expect(bestBound([], r(39, 4000))).toEqual({ perPercent: 100, points: 39 });
});

test('the cleanest interval wins over mixed ones', () => {
  const past = [r(40, 4000), r(60, 6000)]; // 20 points, mostly outside
  // 20 clean points: 10 000 units over (20 + 1) at least
  const bound = bestBound(past, r(80, 16_000));
  expect(bound?.perPercent).toBeCloseTo(10_000 / 21);
  expect(bound?.points).toBe(20);
});

test('intervals under 5 points or from another window are ignored', () => {
  expect(bestBound([r(40, 0)], r(43, 99_000))?.points).toBe(43);
  expect(bestBound([r(1, 0, 0, RESET - 168 * H)], r(3, 99_000))).toBeUndefined();
});

test('a clean measure uses the points as shown', () => {
  expect(cleanMeasure(r(50, 1000), r(60, 6000))).toEqual({ perPercent: 500, points: 10 });
  expect(cleanMeasure(r(50, 1000), r(52, 6000))).toBeUndefined();
  expect(cleanMeasure(r(50, 1000), r(60, 6000, 6000, RESET + 168 * H))).toBeUndefined();
});

test('keeps the higher of two measures', () => {
  const a = { perPercent: 1, points: 5 };
  const b = { perPercent: 2, points: 5 };
  expect(higher(a, b)).toBe(b);
  expect(higher(undefined, a)).toBe(a);
  expect(higher(a, undefined)).toBe(a);
});

test('outside usage after a clean measure does not change the VS Code share', () => {
  const learned = { clean: { perPercent: 500, points: 10 } };
  expect(estimate(r(30, 5000), learned)).toMatchObject({ account: 30, vscode: 10, exact: true });
  expect(estimate(r(90, 5000), learned)).toMatchObject({ account: 90, vscode: 10, exact: true });
});

test('without a clean or manual measure the figure is a maximum', () => {
  expect(estimate(r(80, 40_500), { auto: { perPercent: 500, points: 80 } })).toMatchObject({ vscode: 80, exact: false });
});

test('an interval proving 1 % is worth more corrects a polluted clean measure', () => {
  const learned = { clean: { perPercent: 100, points: 10 }, auto: { perPercent: 500, points: 20 } };
  expect(estimate(r(30, 5000), learned)).toMatchObject({ vscode: 10, exact: true, points: 20 });
});

test('other local clients count towards the quota value but not towards VS Code', () => {
  expect(estimate(r(30, 10_000, 2500), { clean: { perPercent: 500, points: 10 } })?.vscode).toBe(5);
});

test('VS Code can never exceed the account', () => {
  expect(estimate(r(12, 90_000), { manual: 100 })?.vscode).toBe(12);
});

const reference = { min: 400, mid: 500, max: 800 };

test('published figures give a central share and a range without any test', () => {
  expect(estimate(r(80, 20_000), { reference })).toMatchObject({
    vscode: 40, low: 25, high: 50, exact: true, basis: 'reference',
  });
});

test('past weeks raise the floor of the published range', () => {
  // A past week already held 600 units per percent: the published low and centre cannot be right.
  const e = estimate(r(80, 24_000), { reference, floor: 600 });
  expect(e).toMatchObject({ vscode: 40, low: 30, high: 40 });
});

test('a clean measure replaces the published figures', () => {
  const e = estimate(r(80, 20_000), { reference, clean: { perPercent: 1000, points: 10 } });
  expect(e).toMatchObject({ vscode: 20, low: 20, high: 20, basis: 'clean' });
});
