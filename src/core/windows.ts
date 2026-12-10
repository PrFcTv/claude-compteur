/** Quota windows (5 h and weekly) and calibration. Pure functions, no I/O. */
export interface Span {
  start: number;
  /** When the window empties; undefined when unknown. */
  reset: number | undefined;
}

/**
 * The 5-hour window opens with the first message and lasts `periodMs`.
 * `anchor` is a reset time read from /usage: it is authoritative until it
 * passes, then the next window opens with the first later message.
 * `stamps` must be sorted ascending.
 */
export function sessionSpan(
  stamps: number[],
  anchor: number | undefined,
  periodMs: number,
  now: number,
): Span {
  if (anchor !== undefined && now < anchor) {
    return { start: anchor - periodMs, reset: anchor };
  }
  let start = now;
  let end = anchor ?? -Infinity;
  for (const t of stamps) {
    if (t >= end && t <= now) {
      start = t;
      end = t + periodMs;
    }
  }
  return end > now && start !== now ? { start, reset: end } : { start: now, reset: undefined };
}

/** The weekly limit resets at a fixed time; without an anchor it is rolling. */
export function weeklySpan(anchor: number | undefined, periodMs: number, now: number): Span {
  if (anchor === undefined) return { start: now - periodMs, reset: undefined };
  const start = anchor + Math.floor((now - anchor) / periodMs) * periodMs;
  return { start, reset: start + periodMs };
}

/** "3h12", "45m", "2j 4h", "14:30" or "2026-01-14 09:00" (local time). */
export function parseReset(text: string, now: number): number | undefined {
  const input = text.trim().toLowerCase();

  const full = /^(\d{4})-(\d{2})-(\d{2})[ t](\d{1,2})[:h](\d{2})$/.exec(input);
  if (full) {
    const [, y, mo, d, h, mi] = full.map(Number);
    const at = new Date(y, mo - 1, d, h, mi).getTime();
    return at > now ? at : undefined;
  }

  const clock = /^(\d{1,2}):(\d{2})$/.exec(input);
  if (clock) {
    const [, h, mi] = clock.map(Number);
    if (h > 23 || mi > 59) return undefined;
    const at = new Date(now);
    at.setHours(h, mi, 0, 0);
    if (at.getTime() <= now) at.setDate(at.getDate() + 1);
    return at.getTime();
  }

  const span = /^(?:(\d+)\s*[jd])?\s*(?:(\d+)\s*h)?\s*(?:(\d+)\s*m?)?$/.exec(input);
  if (span && input !== '') {
    const [d, h, m] = [span[1], span[2], span[3]].map((v) => Number(v ?? 0));
    const ms = ((d * 24 + h) * 60 + m) * 60_000;
    return ms > 0 ? now + ms : undefined;
  }

  return undefined;
}

/** Window budget implied by "this much usage is `percent` % of the limit". */
export function calibrate(used: number, percent: number): number | undefined {
  if (used <= 0 || !(percent > 0 && percent <= 100)) return undefined;
  return Math.round(used / (percent / 100));
}
