/**
 * Weighs a request in "equivalent tokens": what it would cost at API prices,
 * expressed in Opus 5.5 input tokens. Anthropic does not publish how
 * subscription quotas are counted, so API price ratios are the best proxy.
 */
export interface Weighable {
  input: number;
  output: number;
  /** All cache writes, 5-minute and 1-hour together. */
  cacheCreate: number;
  /** The 1-hour part of cacheCreate. */
  cacheCreate1h?: number;
  cacheRead: number;
}

interface Price {
  input: number;
  output: number;
  cacheRead: number;
}

// USD per million tokens. Cache writes cost 1.25x input (5 min) or 2x (1 h).
const PRICES: Record<string, Price> = {
  opus: { input: 4, output: 20, cacheRead: 0.2 },
  sonnet: { input: 2, output: 10, cacheRead: 0.1 },
  haiku: { input: 0.1, output: 0.5, cacheRead: 0.01 },
  fable: { input: 8, output: 40, cacheRead: 0.2 },
};

/** USD per million equivalent tokens. */
export const UNIT_PRICE = PRICES.opus.input;

function priceOf(model: string | undefined): Price {
  const name = (model ?? '').toLowerCase();
  const family = Object.keys(PRICES).find((f) => name.includes(f));
  return PRICES[family ?? 'opus'];
}

export function equivalentTokens(r: Weighable, model: string | undefined): number {
  const p = priceOf(model);
  const long = Math.min(r.cacheCreate1h ?? 0, r.cacheCreate);
  const cost =
    r.input * p.input +
    r.output * p.output +
    (r.cacheCreate - long) * p.input * 1.25 +
    long * p.input * 2 +
    r.cacheRead * p.cacheRead;
  return Math.round(cost / UNIT_PRICE);
}
