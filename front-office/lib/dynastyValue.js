// Dynasty value for the coming class: what a prospect is worth in a dynasty rookie draft, and the range
// of NFL careers his college profile has led to. This is what the class rankings run on.
//
//   Market (MARKET_W): where the fantasy rookie boards and mocks take him (the 1QB consensus from
//     lib/rookieBoards.js, the same order the mock draft uses). Rookie-draft value falls off fast, so
//     a spot is worth 0.5 ^ ((spot − 1) / 12): 1.01 = 1, 2.01 = 0.5, 3.01 = 0.25.
//   Ceiling (CEILING_W): how often his closest past players at the position (by college production
//     grades and by how highly they were valued; see comps) had a top-12 season in four NFL years.
//   Floor (FLOOR_W): how often those same comps avoided a bust (a season inside FLOOR_MISS).
//
// The NFL draft slot is left out on purpose: it drives the Alpha Finder and the landing spot, not
// this order. Ceiling and floor finishes are read off the comps' actual best finishes: the ceiling is
// the finish the best tenth of them reached, the floor the one two-thirds of them reached.

import { boardConsensus } from "./rookieBoards";

export const MARKET_W = 0.5;
export const CEILING_W = 0.3;
export const FLOOR_W = 0.2;
const MARKET_HALF = 12; // a 12-team round
export const DV_COMPS = 20;
const FLOOR_MISS = { QB: 24, TE: 24, RB: 36, WR: 36 };
const MISS = 99;

const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];

// Comps: past players at the position with a finished four-year window, closest by the college grades
// both players have and by how highly they were valued. The value match stops a likely early pick being
// compared with seventh-rounders who never got a real chance. For past players it's their place among
// the skill players taken in their draft (the 6th QB/RB/WR/TE off the board was worth about a 1.06
// rookie pick); for the prospect it's his rookie-market spot. A factor of two apart in that order
// counts like one grade point of college profile. The NFL projection for the coming class isn't used.
const VALUE_SCALE = 1 / Math.LN2;
function comps(x, done, spot, n) {
  return done
    .filter((y) => y.pos === x.pos && y.draftYear !== x.draftYear)
    .map((y) => {
      const keys = Object.keys(x.grades).filter((k) => x.grades[k] != null && y.grades[k] != null);
      if (keys.length < 3) return null;
      const dp = Math.sqrt(keys.reduce((s, k) => s + (x.grades[k] - y.grades[k]) ** 2, 0) / keys.length);
      const dv = y.skillOrder ? VALUE_SCALE * Math.abs(Math.log(spot) - Math.log(y.skillOrder)) : 3;
      return { y, d: Math.sqrt(dp * dp + dv * dv) };
    })
    .filter(Boolean)
    .sort((a, b) => a.d - b.d)
    .slice(0, n);
}

// Each past player's place among the QBs, RBs, WRs and TEs taken in his draft.
function setSkillOrder(history) {
  const byYear = {};
  for (const y of history) if (y.pick != null) (byYear[y.draftYear] ||= []).push(y);
  for (const list of Object.values(byYear)) list.sort((a, b) => a.pick - b.pick).forEach((y, i) => (y.skillOrder = i + 1));
}

export const finishLabel = (pos, f) => (f == null || f >= MISS ? "Bust" : `${pos}${f}`);

// boardRows: mergeBoards() output for the rookie boards (snapshot or live). Sets x.dv on each prospect:
// { value, market: { spot, score }, ceiling: { finish, rate }, floor: { finish, rate }, comps: n }.
export function attachDynastyValue(prospects, history, boardRows = []) {
  setSkillOrder(history);
  const done = history.filter((y) => y.outcome?.complete);
  const cons = boardConsensus(boardRows, false);
  const spotOf = {};
  for (const r of cons) spotOf[r.key] = r.cons;
  const key = (name) => String(name || "").toLowerCase().replace(/[.'’]/g, "").replace(/"[^"]*"/g, "").replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, "").replace(/[^a-z]+/g, " ").trim();
  const alias = { "ryan williams": "ryan coleman williams", "colin dixon": "collin dixon", "daylan smothers": "hollywood smothers", "deshaun bishop": "desean bishop", "jaheim white": "jahiem white" };
  // Not on any rookie board: valued as if just past the deepest listed spot.
  const deepest = Math.max(48, ...Object.values(spotOf).filter(Number.isFinite));

  for (const x of prospects) {
    const k = key(x.name);
    const spot = spotOf[alias[k] || k] ?? null;
    const near = comps(x, done, spot ?? deepest + 6, DV_COMPS);
    const w = near.map((c) => 1 / (0.25 + c.d));
    const W = w.reduce((a, b) => a + b, 0) || 1;
    const rate = (hit) => near.reduce((t, c, i) => t + (hit(c.y.outcome.best4) ? w[i] : 0), 0) / W;
    const finishes = near.map((c) => c.y.outcome.best4 ?? MISS).sort((a, b) => a - b);
    x.dv = {
      market: { spot, score: 0.5 ** (((spot ?? deepest + 6) - 1) / MARKET_HALF) },
      ceiling: { finish: finishes.length ? quantile(finishes, 0.1) : null, rate: near.length ? rate((b) => b != null && b <= 12) : 0 },
      floor: { finish: finishes.length ? quantile(finishes, 2 / 3) : null, rate: near.length ? rate((b) => b != null && b <= FLOOR_MISS[x.pos]) : 0 },
      comps: near.length,
      compList: near.map((c) => ({ id: c.y.id, name: c.y.name, draftYear: c.y.draftYear, pick: c.y.pick, best4: c.y.outcome.best4 ?? null })),
    };
  }
  // Ceiling and floor rates are scaled to the best at the same position in the class, so the market
  // (which already prices position) sets value across positions, and comps adjust within them. The
  // parts are combined as a weighted geometric mean: a player no rookie board lists stays low however
  // good his comps look (past drafts only hold players who were drafted, so their comps flatter them).
  const best = {};
  for (const x of prospects) {
    const b = (best[x.pos] ||= { c: 1e-9, f: 1e-9 });
    b.c = Math.max(b.c, x.dv.ceiling.rate);
    b.f = Math.max(b.f, x.dv.floor.rate);
  }
  for (const x of prospects) {
    const d = x.dv;
    const c = Math.max(0.05, d.ceiling.rate / best[x.pos].c);
    const f = Math.max(0.05, d.floor.rate / best[x.pos].f);
    d.value = Math.round(1000 * d.market.score ** MARKET_W * c ** CEILING_W * f ** FLOOR_W) / 10;
  }
  return prospects;
}
