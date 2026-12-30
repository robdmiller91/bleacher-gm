// Draft projections for the coming class: NFL draft slot and top-12 hit chance.

// Last pick of each round in the 2026 draft (7 rounds; compensatory picks make rounds 3-7 longer than 32).
// Update after each draft. Big-board ranks past the last pick aren't a draft slot: he projects as undrafted.
export const ROUND_ENDS = [32, 64, 100, 140, 181, 216, 257];
export const LAST_PICK = ROUND_ENDS[ROUND_ENDS.length - 1];

// Big-board rank read as a draft slot, or null when unranked or past the last pick.
export function draftSlot(rank) {
  if (!rank || rank > LAST_PICK) return null;
  const i = ROUND_ENDS.findIndex((end) => rank <= end);
  return { round: i + 1, pick: rank - (ROUND_ENDS[i - 1] || 0), overall: rank };
}

// Chance of hearing his name called at all, from big-board rank (judgement call, not fitted):
// a logistic centred on board rank 224, since boards rank more players than get drafted
// (the draft itself runs to pick 257). Unranked prospects sit at rank 260.
export function draftedChance(rank) {
  const r = rank || 260;
  return Math.min(99, Math.max(1, Math.round(100 / (1 + Math.exp((r - 224) / 22)))));
}

// Top-12 season chance: past hit rates for his tier and for his projected round, weighted by
// sample size; ± is a 95% interval on the combined sample.
export function hitChance(x, hitRates, tierHits) {
  const parts = [tierHits?.[x.pos]?.[(x.gradeTier || x.tier).key], hitRates?.[x.pos]?.[x.round || "R6-7"]].filter((h) => h?.n);
  const n = parts.reduce((s, h) => s + h.n, 0);
  if (!n) return null;
  const p = parts.reduce((s, h) => s + h.top12 * h.n, 0) / n / 100;
  return { pct: Math.round(p * 100), pm: Math.max(1, Math.round(196 * Math.sqrt((p * (1 - p)) / n))), n };
}
