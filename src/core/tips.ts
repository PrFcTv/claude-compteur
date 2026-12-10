import type { SessionTimeline } from '../transcripts/types';

export interface Summary {
  requests: number;
  /** Shares of equivalent tokens, 0..1. */
  opusShare: number;
  cacheReadShare: number;
  subagentShare: number;
  /** Mean raw tokens sent per request (input + cache writes + cache reads). */
  avgContext: number;
}

export function summarize(timelines: SessionTimeline[], windowMs: number, now: number): Summary {
  let requests = 0;
  let total = 0;
  let opus = 0;
  let sub = 0;
  let reread = 0;
  let context = 0;
  for (const t of timelines) {
    for (const e of t.entries) {
      if (e.timestampMs < now - windowMs || e.timestampMs > now) continue;
      requests += 1;
      total += e.total;
      if (e.model?.includes('opus') || e.model === undefined) {
        opus += e.total;
        // cache reads at Opus price (0.05 equivalent token each)
        reread += e.cacheRead * 0.05;
      } else if (e.model.includes('sonnet')) {
        reread += e.cacheRead * 0.025;
      } else if (e.model.includes('fable')) {
        reread += e.cacheRead * 0.05;
      }
      if (e.subagent) sub += e.total;
      context += e.input + e.cacheCreate + e.cacheRead;
    }
  }
  const share = (n: number): number => (total > 0 ? Math.min(1, n / total) : 0);
  return {
    requests,
    opusShare: share(opus),
    cacheReadShare: share(reread),
    subagentShare: share(sub),
    avgContext: requests > 0 ? context / requests : 0,
  };
}

const pct = (n: number): string => `${Math.round(n * 100)} %`;

/** At most three tips, biggest lever first. */
export function buildTips(s: Summary): string[] {
  if (s.requests === 0) return [];
  const tips: string[] = [];
  if (s.avgContext > 100_000) {
    tips.push(
      `Chaque requête renvoie environ ${Math.round(s.avgContext / 1000)} k tokens de contexte : /clear entre deux tâches, /compact au milieu d'une longue.`,
    );
  }
  if (s.opusShare > 0.5) {
    tips.push(`Opus pèse ${pct(s.opusShare)} : passez sur Sonnet (/model) pour les tâches courantes.`);
  }
  if (s.subagentShare > 0.25) {
    tips.push(`Les sous-agents pèsent ${pct(s.subagentShare)} : en lancer moins, ou sur un modèle plus léger.`);
  }
  if (s.cacheReadShare > 0.4) {
    tips.push(`La relecture du contexte pèse ${pct(s.cacheReadShare)} : des sessions plus courtes la réduisent.`);
  }
  tips.push('/context montre ce qui occupe la fenêtre : serveurs MCP inutiles, longs CLAUDE.md.');
  return tips.slice(0, 3);
}
