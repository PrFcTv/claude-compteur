/**
 * Estimates the share of a quota window used by this computer's VS Code.
 *
 * VS Code's share is its local units divided by what 1 % of the window is
 * worth. That value belongs to the plan, not to the week: once measured,
 * usage elsewhere cannot change the figure.
 *
 * Between two readings the account may have been used elsewhere, which only
 * makes 1 % look cheaper. So the highest interval is the closest to the truth,
 * and the share it gives is a maximum (given the model weighting).
 */
export interface Reading {
  at: number;
  /** Account usage of the window, 0..100, whole numbers. */
  percent: number;
  /** Units used on this computer since the window started, all clients. */
  units: number;
  /** The part of `units` that comes from VS Code. */
  here: number;
  reset: number | undefined;
}

export interface Measure {
  perPercent: number;
  /** Percentage points the measure spans. */
  points: number;
}

export interface Learned {
  /** Best bound seen in ordinary use. */
  auto?: Measure;
  /** Made while the account was used here only. */
  clean?: Measure;
  /** Units per percent from a manual calibration. */
  manual?: number;
  /** Units per percent proven by a past week of local usage. */
  floor?: number;
  /** Units per percent from published measurements. */
  reference?: { min: number; mid: number; max: number };
}

export interface Estimate {
  account: number;
  /** Share of the window used here; a maximum while !exact. */
  vscode: number;
  /** Plausible range around `vscode`. */
  low: number;
  high: number;
  /** False when `vscode` is only a maximum. */
  exact: boolean;
  basis: 'clean' | 'manual' | 'reference' | 'bound';
  points: number;
}

/** Below this change, the weighting noise of a short interval is too large. */
const MIN_POINTS = 5;
const MIN_CLEAN_POINTS = 3;
const SAME_RESET_MS = 3_600_000;

function sameWindow(a: Reading, b: Reading): boolean {
  return Math.abs((a.reset ?? 0) - (b.reset ?? 0)) <= SAME_RESET_MS;
}

export function higher(a: Measure | undefined, b: Measure | undefined): Measure | undefined {
  if (a === undefined) return b;
  return b !== undefined && b.perPercent > a.perPercent ? b : a;
}

/** Best bound ending at `now`, from the window start or an earlier reading. */
export function bestBound(past: Reading[], now: Reading): Measure | undefined {
  const start: Reading = { ...now, percent: 0, units: 0 };
  let best: Measure | undefined;
  for (const from of [start, ...past]) {
    const points = now.percent - from.percent;
    const units = now.units - from.units;
    if (!sameWindow(from, now) || points < MIN_POINTS || units <= 0) continue;
    // Whole percents hide up to one point: assume it, so the bound holds.
    best = higher(best, { perPercent: units / (points + 1), points });
  }
  return best;
}

/** `from` to `to` with the account used on this computer only. */
export function cleanMeasure(from: Reading, to: Reading): Measure | undefined {
  const points = to.percent - from.percent;
  const units = to.units - from.units;
  if (!sameWindow(from, to) || points < MIN_CLEAN_POINTS || units <= 0) return undefined;
  return { perPercent: units / points, points };
}

export function estimate(now: Reading, learned: Learned): Estimate {
  const { auto, clean, manual, reference, floor = 0 } = learned;
  // No value of 1 % can be below what was actually observed.
  const lower = Math.max(auto?.perPercent ?? 0, floor);
  const share = (perPercent: number): number =>
    perPercent > 0 ? Math.min(now.percent, now.here / perPercent) : now.here > 0 ? now.percent : 0;
  const result = (basis: Estimate['basis'], mid: number, min = mid, max = mid): Estimate => ({
    account: now.percent,
    vscode: share(mid),
    low: share(max),
    high: share(min),
    exact: basis !== 'bound',
    basis,
    points: auto?.points ?? 0,
  });

  const certified = clean?.perPercent ?? manual;
  if (certified !== undefined) {
    return result(clean === undefined ? 'manual' : 'clean', Math.max(certified, lower));
  }
  if (reference !== undefined) {
    const min = Math.max(reference.min, lower);
    const max = Math.max(reference.max, min);
    return result('reference', Math.min(Math.max(reference.mid, min), max), min, max);
  }
  return result('bound', lower);
}
