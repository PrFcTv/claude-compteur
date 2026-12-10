import { test, expect } from 'vitest';
import { parseUsage, parseResetDate } from './usage';

const NOW = new Date(2026, 11, 10, 11, 0).getTime();
const SAT = new Date(2026, 11, 12, 18, 0).getTime();

test('reads the weekly lines of the real output', () => {
  const text = [
    'You are currently using your subscription to power your Claude Code usage',
    '',
    'Current week (all models): 79% used · resets Dec 12, 6pm (Europe/Paris)',
    'Current week (Fable): 65% used · resets Dec 12, 6pm (Europe/Paris)',
    '',
    "What's contributing to your usage?",
    '  64%  Start fresh when you switch tasks · run /clear',
  ].join('\n');
  expect(parseUsage(text, NOW)).toEqual({
    week: { percent: 79, reset: SAT },
    fable: { percent: 65, reset: SAT },
  });
});

test('reads the session line when there is one', () => {
  const text = 'Current session: 12% used · resets 3:40pm (Europe/Paris)\nCurrent week (all models): 3% used';
  expect(parseUsage(text, NOW)).toEqual({
    session: { percent: 12, reset: new Date(2026, 11, 10, 15, 40).getTime() },
    week: { percent: 3, reset: undefined },
  });
});

test('returns undefined when there is no weekly figure', () => {
  expect(parseUsage('Invalid API key', NOW)).toBeUndefined();
});

test('parses reset labels, rolling over midnight and new year', () => {
  expect(parseResetDate('Dec 12, 6pm', NOW)).toBe(SAT);
  expect(parseResetDate('Dec 12 at 6:30am', NOW)).toBe(new Date(2026, 11, 12, 6, 30).getTime());
  expect(parseResetDate('12am', NOW)).toBe(new Date(2026, 11, 11, 0, 0).getTime());
  expect(parseResetDate('Jan 2, 12pm', NOW)).toBe(new Date(2027, 0, 2, 12, 0).getTime());
  expect(parseResetDate('soon', NOW)).toBeUndefined();
});
