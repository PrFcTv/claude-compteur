import { test, expect } from 'vitest';
import { estimate, type Reading } from './estimate';

const H = 3_600_000;
const RESET = 1000 * H;
const r = (at: number, percent: number, units: number, reset = RESET): Reading => ({ at: at * H, percent, units, reset });

test('without a clean interval the account figure is an upper bound', () => {
  expect(estimate([r(1, 40, 1000)])).toMatchObject({ account: 40, vscode: 40, exact: false, coverage: 0 });
});

test('learns the value of one percent from what moved between two readings', () => {
  // +10 % of the account for +5000 local units: 500 units per percent.
  const e = estimate([r(1, 40, 1000), r(2, 50, 6000)]);
  expect(e).toMatchObject({ account: 50, exact: true, coverage: 10 });
  expect(e?.vscode).toBeCloseTo(12);
});

test('intervals polluted by outside usage do not drag the estimate down', () => {
  const e = estimate([
    r(1, 0, 0),
    r(2, 10, 5000), // clean: 500 per %
    r(3, 20, 10_000), // clean: 500 per %
    r(4, 30, 10_500), // mostly outside: 50 per %
    r(5, 40, 15_500), // clean
  ]);
  expect(e?.vscode).toBeCloseTo(31);
});

test('small steps accumulate until they are large enough to be reliable', () => {
  expect(estimate([r(1, 10, 0), r(2, 12, 1000)])?.exact).toBe(false);
  expect(estimate([r(1, 10, 0), r(2, 12, 1000), r(3, 15, 2500)])?.coverage).toBe(5);
});

test('a reset starts a new interval and the knowledge carries over', () => {
  const next = RESET + 168 * H;
  const e = estimate([r(1, 40, 1000), r(2, 50, 6000), r(3, 2, 500, next)]);
  expect(e).toMatchObject({ account: 2, exact: true });
  expect(e?.vscode).toBeCloseTo(1);
});

test('VS Code can never exceed the account', () => {
  const e = estimate([r(1, 0, 0), r(2, 10, 1000), r(3, 12, 9000)]);
  expect(e?.vscode).toBe(12);
});

test('no readings, no estimate', () => {
  expect(estimate([])).toBeUndefined();
});
