// Team report helpers for the Blueprint page: value against production, positional balance against
// the league average, bench depth, trade currency and what a pick is worth in player terms.
// Pure functions over the league data built in lib/sleeper.js.

import { POSITIONS, quantile, slotEligible } from "./model";

const SLOTS_OFF = ["BN", "IR", "TAXI"];
const MIN_GAMES = 2; // a player needs this many games before his points per game counts

const ppgOf = (p) => (p.gp >= MIN_GAMES && p.ppg != null ? p.ppg : null);
// Out of the lineup for now: on IR, or ruled out / suspended / on PUP by Sleeper's injury status.
const UNAVAILABLE = ["IR", "Out", "PUP", "Sus", "NA"];
const available = (p) => p.status !== "IR" && !UNAVAILABLE.includes(p.injury);
const rosterOf = (data, rid) => Object.values(data.players).filter((p) => p.owner === rid);

// Best lineup by points per game (available players with 2+ games), filling the scarcest slots first.
export function lineupByPoints(roster, rosterPositions) {
  const slots = rosterPositions.filter((s) => !SLOTS_OFF.includes(s));
  const pool = roster
    .filter((p) => !p.devy && available(p) && ppgOf(p) != null)
    .map((p) => ({ ...p, elig: p.eligible || [p.pos] }));
  const order = [...slots].sort(
    (a, b) => pool.filter((p) => slotEligible(a, p.elig)).length - pool.filter((p) => slotEligible(b, p.elig)).length,
  );
  const used = new Set();
  const lineup = [];
  for (const slot of order) {
    const best = pool.filter((p) => !used.has(p.id) && slotEligible(slot, p.elig)).sort((a, b) => ppgOf(b) - ppgOf(a))[0];
    if (best) {
      used.add(best.id);
      lineup.push({ slot, p: best });
    }
  }
  return { ids: used, lineup, points: lineup.reduce((s, x) => s + ppgOf(x.p), 0) };
}

// Each team's dynasty value against its points per game this season. Teams split into four groups at
// the league medians: Dominant (both high), Fragile contender (scores now, thin value),
// Future contender (value not yet scoring) and Rebuild (both low).
export const QUADRANTS = {
  dominant: { label: "Dominant", color: "#22c55e", note: "Scoring now and built to last" },
  fragile: { label: "Fragile contender", color: "#f59e0b", note: "Scoring now on less value than the league's best" },
  future: { label: "Future contender", color: "#3b82f6", note: "The value is there; the points haven't caught up" },
  rebuild: { label: "Rebuild", color: "#ef4444", note: "Below the league middle on both" },
};
export function valueVsProduction(data) {
  const week = data.state.week;
  const rows = data.teams.map((t) => {
    const games = data.weekly.filter((w) => w.rosterId === t.rosterId && w.week < week && w.points > 0);
    const ppg = games.length ? games.reduce((s, w) => s + w.points, 0) / games.length : null;
    return { t, value: t.totalValue, ppg };
  });
  const scored = rows.filter((r) => r.ppg != null);
  const midV = quantile(rows.map((r) => r.value), 0.5);
  const midP = scored.length ? quantile(scored.map((r) => r.ppg), 0.5) : null;
  for (const r of rows) {
    const hiV = r.value >= midV;
    const hiP = r.ppg != null && midP != null && r.ppg >= midP;
    r.quad = hiV && hiP ? "dominant" : hiP ? "fragile" : hiV ? "future" : "rebuild";
  }
  return { rows, midV, midP };
}

// Each position room (and the pick stash) against the league average, as a percentage, with its rank.
export function positionalBalance(data, rid) {
  const team = data.teams.find((t) => t.rosterId === rid);
  const keys = [...POSITIONS.map((k) => [k, k]), ["PICKS", "pickValue"]];
  return keys.map(([label, key]) => {
    const avg = data.teams.reduce((s, t) => s + (t[key] || 0), 0) / data.teams.length || 1;
    return { label, key, pct: ((team[key] || 0) / avg - 1) * 100, rank: team[`${key}Rank`] };
  });
}

// Bench depth: for each position, the best available backup behind this team's points lineup. A backup
// is "startable" when he scores at least as well as the bottom quarter of the league's starters there.
export function benchDepth(data, rid) {
  const slots = data.league.rosterPositions;
  const lineups = Object.fromEntries(data.teams.map((t) => [t.rosterId, lineupByPoints(rosterOf(data, t.rosterId), slots)]));
  const backupOf = (teamId, pos) =>
    rosterOf(data, teamId)
      .filter((p) => p.pos === pos && !lineups[teamId].ids.has(p.id) && available(p) && ppgOf(p) != null)
      .sort((a, b) => ppgOf(b) - ppgOf(a))[0] || null;
  const rows = [];
  for (const pos of POSITIONS) {
    if (!slots.some((s) => !SLOTS_OFF.includes(s) && slotEligible(s, [pos]))) continue;
    const starters = data.teams.flatMap((t) => lineups[t.rosterId].lineup.filter((x) => x.p.pos === pos).map((x) => ppgOf(x.p)));
    const line = starters.length ? quantile(starters, 0.25) : null;
    const all = data.teams.map((t) => ({ rid: t.rosterId, b: backupOf(t.rosterId, pos) }));
    const mine = all.find((x) => x.rid === rid)?.b || null;
    const myPpg = mine ? ppgOf(mine) : 0;
    const rank = 1 + all.filter((x) => (x.b ? ppgOf(x.b) : 0) > myPpg).length;
    const passing = all.filter((x) => x.b && line != null && ppgOf(x.b) >= line).length;
    const beats = mine && starters.length ? (starters.filter((v) => myPpg > v).length / starters.length) * 100 : 0;
    rows.push({ pos, backup: mine, ppg: mine ? myPpg : null, line, covered: !!mine && line != null && myPpg >= line, rank, passing, beats });
  }
  return { rows, points: lineups[rid]?.points || 0, lineup: lineups[rid]?.lineup || [] };
}

// Trade currency: how easily this roster can make a deal without hurting its lineup. Four counts,
// each scored by where the team ranks in the league, averaged to 0-10:
//   top players (top 100 overall by dynasty value), 1st- and 2nd-round picks in the next two drafts,
//   value spread (less of it in the top three players is easier to trade), and movable bench pieces
//   (non-starters worth 1,500+).
const TOP_PLAYERS = 100;
const MOVABLE = 1500;
export function tradeCurrency(data, rid, starterIds) {
  const seasons = [...new Set(data.picks.map((k) => k.season))].sort().slice(0, 2);
  const stats = data.teams.map((t) => {
    const roster = rosterOf(data, t.rosterId).filter((p) => p.value > 0 && !p.devy);
    const vals = roster.map((p) => p.value).sort((a, b) => b - a);
    const total = vals.reduce((a, b) => a + b, 0) || 1;
    const starters = starterIds(t.rosterId);
    return {
      rid: t.rosterId,
      top: roster.filter((p) => p.ovrRank && p.ovrRank <= TOP_PLAYERS).length,
      picks: data.picks.filter((k) => k.owner === t.rosterId && k.round <= 2 && seasons.includes(k.season)).length,
      top3: (vals.slice(0, 3).reduce((a, b) => a + b, 0) / total) * 100,
      movable: roster.filter((p) => !starters.has(p.id) && p.value >= MOVABLE).length,
    };
  });
  const pctile = (key, higherBetter, v) => {
    const others = stats.map((s) => s[key]);
    const below = others.filter((x) => (higherBetter ? x < v : x > v)).length;
    const ties = others.filter((x) => x === v).length - 1;
    return (below + ties / 2) / Math.max(1, others.length - 1);
  };
  const mine = stats.find((s) => s.rid === rid);
  const avg = (key) => stats.reduce((s, x) => s + x[key], 0) / stats.length;
  const metrics = [
    { key: "top", label: `Top-${TOP_PLAYERS} players`, value: mine.top, avg: avg("top"), better: "high" },
    { key: "picks", label: `1sts & 2nds (${seasons.join(", ")})`, value: mine.picks, avg: avg("picks"), better: "high" },
    { key: "top3", label: "Value in top 3 players", value: mine.top3, avg: avg("top3"), better: "low", pct: true },
    { key: "movable", label: `Movable bench (${MOVABLE.toLocaleString()}+)`, value: mine.movable, avg: avg("movable"), better: "high" },
  ];
  const score = (metrics.reduce((s, m) => s + pctile(m.key, m.better === "high", m.value), 0) / metrics.length) * 10;
  const label = score >= 7.5 ? "Easy" : score >= 5 ? "Moderate" : score >= 2.5 ? "Hard" : "Very hard";
  return { score, label, metrics };
}

// The dynasty player whose value is closest to a pick's, e.g. "about the #42 player (Name)".
export function pickEquivalent(value, players) {
  let best = null;
  for (const p of Object.values(players)) {
    if (!p.ovrRank || !p.value) continue;
    if (!best || Math.abs(p.value - value) < Math.abs(best.value - value)) best = p;
  }
  return best;
}

// Player value now against 30 days ago (FantasyCalc's 30-day trend), for every team.
export function valueChange(data) {
  const rows = data.teams.map((t) => {
    const roster = rosterOf(data, t.rosterId).filter((p) => !p.devy);
    const now = roster.reduce((s, p) => s + (p.value || 0), 0);
    const before = roster.reduce((s, p) => s + (p.value || 0) - (p.trend || 0), 0);
    return { rid: t.rosterId, now, change: before ? ((now - before) / before) * 100 : 0 };
  });
  rows.forEach((r) => {
    r.rank = 1 + rows.filter((x) => x.change > r.change).length;
  });
  return Object.fromEntries(rows.map((r) => [r.rid, r]));
}
