import { test, expect } from 'vitest';
import { sessionSpan, weeklySpan, parseReset, calibrate } from './windows';

const H = 3_600_000;
const D = 24 * H;
const T0 = Date.parse('2026-01-10T12:00:00Z');

test('session window uses the anchored reset while it is in the future', () => {
  expect(sessionSpan([], T0 + 2 * H, 5 * H, T0)).toEqual({ start: T0 - 3 * H, reset: T0 + 2 * H });
});

test('without anchor a session window opens at the first message and lasts its period', () => {
  const stamps = [T0 - 7 * H, T0 - 6 * H, T0 - 1 * H, T0 - 0.5 * H];
  expect(sessionSpan(stamps, undefined, 5 * H, T0)).toEqual({ start: T0 - H, reset: T0 + 4 * H });
});

test('after an expired anchor the next window opens at the first later message', () => {
  const stamps = [T0 - 8 * H, T0 - 2 * H];
  expect(sessionSpan(stamps, T0 - 4 * H, 5 * H, T0)).toEqual({ start: T0 - 2 * H, reset: T0 + 3 * H });
});

test('session window is empty when the last one has expired', () => {
  expect(sessionSpan([T0 - 9 * H], undefined, 5 * H, T0)).toEqual({ start: T0, reset: undefined });
});

test('weekly window repeats every period from the anchor, past or future', () => {
  const anchor = T0 + 2 * D;
  expect(weeklySpan(anchor, 7 * D, T0)).toEqual({ start: anchor - 7 * D, reset: anchor });
  expect(weeklySpan(anchor, 7 * D, T0 + 10 * D)).toEqual({ start: anchor + 7 * D, reset: anchor + 14 * D });
});

test('weekly window is rolling without anchor', () => {
  expect(weeklySpan(undefined, 7 * D, T0)).toEqual({ start: T0 - 7 * D, reset: undefined });
});

test('parseReset accepts durations, a time of day and a full date', () => {
  const now = new Date(2026, 0, 10, 12, 0).getTime();
  expect(parseReset('3h12', now)).toBe(now + 3 * H + 12 * 60_000);
  expect(parseReset('45m', now)).toBe(now + 45 * 60_000);
  expect(parseReset('2j 4h', now)).toBe(now + 2 * D + 4 * H);
  expect(parseReset('14:30', now)).toBe(new Date(2026, 0, 10, 14, 30).getTime());
  expect(parseReset('09:00', now)).toBe(new Date(2026, 0, 11, 9, 0).getTime());
  expect(parseReset('2026-01-14 09:00', now)).toBe(new Date(2026, 0, 14, 9, 0).getTime());
});

test('parseReset rejects garbage and past dates', () => {
  const now = new Date(2026, 0, 10, 12, 0).getTime();
  expect(parseReset('', now)).toBeUndefined();
  expect(parseReset('demain', now)).toBeUndefined();
  expect(parseReset('25:00', now)).toBeUndefined();
  expect(parseReset('2026-01-01 09:00', now)).toBeUndefined();
});

test('calibrate derives the window budget from a percentage', () => {
  expect(calibrate(50_000, 25)).toBe(200_000);
  expect(calibrate(0, 25)).toBeUndefined();
  expect(calibrate(50_000, 0)).toBeUndefined();
  expect(calibrate(50_000, 120)).toBeUndefined();
});
