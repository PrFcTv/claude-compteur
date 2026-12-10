/** Reads the text printed by `claude -p "/usage"`. Pure functions. */
export interface UsageLine {
  percent: number;
  reset: number | undefined;
}

export interface AccountUsage {
  session?: UsageLine;
  week: UsageLine;
  fable?: UsageLine;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "Dec 12, 6pm", "3:40pm": the next such moment, in local time. */
export function parseResetDate(label: string, now: number): number | undefined {
  const m = /^(?:([a-z]{3})[a-z]*\s+(\d{1,2})(?:,|\s+at)?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i.exec(label.trim());
  if (m === null) return undefined;
  const [, month, day, hour, minute, half] = m;
  const h = (Number(hour) % 12) + (half.toLowerCase() === 'pm' ? 12 : 0);
  const at = new Date(now);
  at.setHours(h, Number(minute ?? 0), 0, 0);
  if (month === undefined) {
    if (at.getTime() <= now) at.setDate(at.getDate() + 1);
  } else {
    const index = MONTHS.indexOf(month.toLowerCase());
    if (index < 0) return undefined;
    at.setMonth(index, Number(day));
    // A date well in the past belongs to next year.
    if (at.getTime() < now - 86_400_000) at.setFullYear(at.getFullYear() + 1);
  }
  return at.getTime();
}

export function parseUsage(text: string, now: number): AccountUsage | undefined {
  const line = (title: string): UsageLine | undefined => {
    const m = new RegExp(`^${title}: (\\d+)% used(?:[^\\n]*?resets ([^(\\n]+))?`, 'm').exec(text);
    if (m === null) return undefined;
    return { percent: Number(m[1]), reset: m[2] === undefined ? undefined : parseResetDate(m[2], now) };
  };
  const week = line('Current week \\(all models\\)');
  if (week === undefined) return undefined;
  const session = line('Current session');
  const fable = line('Current week \\(Fable\\)');
  return { ...(session && { session }), week, ...(fable && { fable }) };
}
