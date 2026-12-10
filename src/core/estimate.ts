/**
 * Estimates the share of a quota window used by this computer's VS Code.
 *
 * /usage gives the percentage used by the whole account; local transcripts
 * give the units used here. Comparing how both move between two readings
 * tells what one percent is worth. Usage elsewhere only makes an interval
 * look cheaper (fewer local units for the same percentage), so the estimate
 * leans on the upper intervals.
 */
export interface Reading {
  at: number;
  /** Account usage of the window, 0..100, whole numbers. */
  percent: number;
  /** Local units used since the window started. */
  units: number;
  reset: number | undefined;
}

export interface Estimate {
  account: number;
  /** Estimated share of the window used here; an upper bound while !exact. */
  vscode: number;
  exact: boolean;
  /** Percentage points of account usage the estimate was learnt from. */
  coverage: number;
}

/** Below this change, rounding to whole percents is too coarse. */
const MIN_STEP = 5;
const QUANTILE = 0.7;
const SAME_RESET_MS = 3_600_000;

interface Sample {
  perPercent: number;
  weight: number;
}

function samples(readings: Reading[]): Sample[] {
  const found: Sample[] = [];
  let from: Reading | undefined;
  for (const r of readings) {
    const restarted =
      from === undefined ||
      Math.abs((r.reset ?? 0) - (from.reset ?? 0)) > SAME_RESET_MS ||
      r.percent < from.percent ||
      r.units < from.units;
    if (restarted) {
      from = r;
      continue;
    }
    const step = r.percent - from!.percent;
    if (step < MIN_STEP) continue;
    const units = r.units - from!.units;
    if (units > 0) found.push({ perPercent: units / step, weight: step });
    from = r;
  }
  return found;
}

function weightedQuantile(list: Sample[], q: number): number {
  const sorted = [...list].sort((a, b) => a.perPercent - b.perPercent);
  const target = q * sorted.reduce((sum, s) => sum + s.weight, 0);
  let seen = 0;
  for (const s of sorted) {
    seen += s.weight;
    if (seen >= target) return s.perPercent;
  }
  return sorted[sorted.length - 1].perPercent;
}

/** `fallbackPerPercent` comes from a manual calibration, when there is one. */
export function estimate(readings: Reading[], fallbackPerPercent?: number): Estimate | undefined {
  const last = readings[readings.length - 1];
  if (last === undefined) return undefined;
  const learnt = samples(readings);
  const coverage = learnt.reduce((sum, s) => sum + s.weight, 0);
  const perPercent = learnt.length > 0 ? weightedQuantile(learnt, QUANTILE) : fallbackPerPercent;
  const vscode = perPercent === undefined ? last.percent : Math.min(last.percent, last.units / perPercent);
  return { account: last.percent, vscode, exact: perPercent !== undefined, coverage };
}
