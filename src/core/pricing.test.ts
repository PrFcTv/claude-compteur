import { test, expect } from 'vitest';
import { equivalentTokens } from './pricing';

const zero = { input: 0, output: 0, cacheCreate: 0, cacheCreate1h: 0, cacheRead: 0 };

test('the unit is one Opus 5.5 input token', () => {
  expect(equivalentTokens({ ...zero, input: 1000 }, 'claude-opus-5-5')).toBe(1000);
});

test('output, cache writes and cache reads follow API price ratios', () => {
  expect(equivalentTokens({ ...zero, output: 1000 }, 'claude-opus-5-5')).toBe(5000);
  expect(equivalentTokens({ ...zero, cacheCreate: 1000 }, 'claude-opus-5-5')).toBe(1250);
  // 1h writes are part of cacheCreate and cost 2x input
  expect(equivalentTokens({ ...zero, cacheCreate: 1000, cacheCreate1h: 1000 }, 'claude-opus-5-5')).toBe(2000);
  expect(equivalentTokens({ ...zero, cacheRead: 1000 }, 'claude-opus-5-5')).toBe(50);
});

test('cheaper models weigh less, Fable weighs more', () => {
  const r = { ...zero, input: 1000 };
  expect(equivalentTokens(r, 'claude-sonnet-5-5')).toBe(500);
  expect(equivalentTokens(r, 'claude-haiku-5-5')).toBe(25);
  expect(equivalentTokens(r, 'claude-fable-5-2')).toBe(2000);
});

test('unknown or missing model is weighed like Opus 5.5', () => {
  expect(equivalentTokens({ ...zero, input: 10 }, undefined)).toBe(10);
  expect(equivalentTokens({ ...zero, input: 10 }, 'something-else')).toBe(10);
});
