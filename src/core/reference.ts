/**
 * What a full week of Claude Max 20x ("Ultra") is worth, in API-equivalent
 * dollars. Anthropic publishes no figure: these are third-party measurements
 * taken between September and December 2026, listed in the README.
 */
import { UNIT_PRICE } from './pricing';

export const PUBLISHED_WEEKLY_USD = { min: 1590, mid: 2270, max: 2700 };

/** Units that make 1 % of a window worth `usd` dollars in total. */
export function unitsPerPercent(usd: number): number {
  return usd / 100 / (UNIT_PRICE / 1_000_000);
}
