// Alpha Finder: later-round QBs, RBs, WRs and TEs with the college profile of past NFL stars.
// The scores come from scripts/alpha_finder.py (method and tests are described there); this file
// only loads and summarises its two output files.

import { parseCsv } from "./model";
import { PROSPECT_CLASS, isStaying, slug } from "./prospects";

export const ALPHA_POSITIONS = ["QB", "WR", "RB", "TE"];
export const ALPHA_LINE = 67; // trait score that earns the Alpha tag: the top third of past later-round picks
export const LATE = 32; // "not a first-rounder": picked or projected after this
export const HIT_LABEL = { QB: "top-12 QB season", WR: "top-24 WR season", RB: "top-24 RB season", TE: "top-12 TE season" };

const pct = (v) => `${(v * 100).toFixed(0)}%`;
const d1 = (v) => v.toFixed(1);
const d2 = (v) => v.toFixed(2);
const year = (v) => (v >= 6 ? "Never" : `Year ${v}`);
export const ALPHA_TRAITS = {
  c_qbr: { label: "Total QBR", fmt: d1, note: "ESPN's 0-100 rating for everything he does, adjusted for opponents; career, games with 10+ passes" },
  c_tds: { label: "Touchdowns per game", fmt: d1, note: "Passing and rushing touchdowns, career" },
  c_tdp: { label: "Touchdown rate", fmt: (v) => `${(v * 100).toFixed(1)}%`, note: "Share of his passes that went for touchdowns, career" },
  c_rypg: { label: "Rushing yards per game", fmt: (v) => v.toFixed(0), note: "Career; sacks count against him in college stats" },
  b_rypg: { label: "Peak rushing yards per game", fmt: (v) => v.toFixed(0), note: "Best season with 100 or more passes" },
  c_tsh: { label: "Target share", fmt: pct, note: "Share of his team's targets in the games he played, career" },
  c_ysh: { label: "Share of passing yards", fmt: pct, note: "Share of his team's receiving yards in the games he played, career" },
  boyr: { label: "Breakout", fmt: year, note: "College year he first took over: 20% of receiving yards (WR), 20% of scrimmage yards (RB) or 15% of receiving yards (TE)" },
  nbo: { label: "Breakout seasons", fmt: (v) => v.toFixed(0), note: "How many seasons he cleared that bar" },
  c_yptpa_hard: { label: "Against good defenses", fmt: d2, note: "Receiving yards per team pass against the better half of pass defenses" },
  b_yptpa: { label: "Peak yards per team pass", fmt: d2, note: "Best season's receiving yards per pass his team threw" },
  ouths: { label: "Years since high school", fmt: (v) => v.toFixed(0), note: "Fewer is better: he left early because he was ready" },
  rgrade: { label: "Recruit grade", fmt: (v) => v.toFixed(0), note: "High-school recruiting grade" },
  c_recpg: { label: "Catches per game", fmt: d1, note: "Career, games played" },
  early_s: { label: "Early share of offense", fmt: pct, note: "Best share of team scrimmage yards in his first two years" },
  c_scrsh: { label: "Share of offense", fmt: pct, note: "Career share of team scrimmage yards in the games he played" },
  b_scrsh_hard: { label: "Share vs good defenses", fmt: pct, note: "Best season's share of scrimmage yards against the better half of pass defenses" },
  c_ypc: { label: "Yards per carry", fmt: d1, note: "Career" },
  wt: { label: "Weight", fmt: (v) => `${v.toFixed(0)} lb`, note: "Listed weight" },
  early: { label: "Early production", fmt: pct, note: "Best share of team receiving yards in his first two years" },
  comp: { label: "Games played", fmt: (v) => v.toFixed(0), note: "College games with a stat" },
};
export const TRAITS_BY_POS = {
  QB: ["c_qbr", "c_tds", "c_tdp", "c_rypg", "b_rypg"],
  WR: ["c_tsh", "c_ysh", "boyr", "nbo", "c_yptpa_hard", "b_yptpa", "ouths", "rgrade"],
  RB: ["c_scrsh", "early_s", "boyr", "b_scrsh_hard", "c_recpg", "b_yptpa", "c_ypc", "wt", "ouths", "rgrade"],
  TE: ["c_tsh", "early", "boyr", "c_recpg", "b_yptpa", "comp", "ouths", "rgrade"],
};

const num = (v) => (v === "" || v == null ? null : Number(v));

export function buildAlpha(playerRows, seasonRows, bioRows = []) {
  // Injuries and other context from the coming class's Notes column (skipping data-entry notes).
  const notes = Object.fromEntries(bioRows.filter((r) => r.Player && r.Notes && !/^(College stats added|Formerly)/.test(r.Notes)).map((r) => [slug(r.Player), r.Notes.replace(/\.$/, "")]));
  const seasons = {};
  for (const r of seasonRows) {
    if (!r.pid) continue;
    const s = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, k === "pid" ? v : num(v)]));
    (seasons[r.pid] = seasons[r.pid] || []).push(s);
  }
  const players = playerRows.filter((r) => r.Id).map((r) => ({
    id: r.Id, name: r.Player, pos: r.Position, school: r.School, year: num(r.Class), pick: num(r.Pick), unranked: r.Unranked === "1",
    score: num(r.Score), chance: num(r.Chance), typical: num(r.Typical), stars: num(r.Stars), games: num(r.Games), estimated: r.Estimated === "1",
    top12: num(r["Top12 All"]) || 0, top24: num(r["Top24 All"]) || 0, best: num(r.Best),
    hit: (num(r[r.Position === "TE" || r.Position === "QB" ? "Top12 3yr" : "Top24 3yr"]) || 0) > 0,
    like: (r.Like || "").split("|").filter(Boolean),
    traits: TRAITS_BY_POS[r.Position].map((k) => ({ key: k, ...ALPHA_TRAITS[k], value: num(r[k]), p: num(r[`p_${k}`]) })),
    seasons: seasons[r.Id] || [],
    note: Number(r.Class) === PROSPECT_CLASS ? notes[r.Id] || "" : "",
  }));
  const thisClass = Math.max(...players.map((x) => x.year));
  // The script prices anyone projected past the last pick like a last-round pick.
  for (const x of players) if (x.year === thisClass && x.pick >= 260) x.unranked = true;
  return { players, byId: Object.fromEntries(players.map((x) => [x.id, x])), thisClass, lastGraded: thisClass - 3 };
}

export async function loadAlpha() {
  const get = async (f) => {
    const r = await fetch(`/data/${f}`);
    if (!r.ok) throw new Error(f);
    return parseCsv(await r.text());
  };
  return buildAlpha(...(await Promise.all([get("alpha_players.csv"), get("alpha_seasons.csv"), get(`prospects_${PROSPECT_CLASS}.csv`)])));
}

export const isAlpha = (x) => x.score >= ALPHA_LINE && !isStaying(x.note);

// How later-round picks turned out with and without the Alpha tag, overall and by pick range.
const RANGES = [["Round 2 range (33–64)", 33, 64], ["Round 3 range (65–105)", 65, 105], ["Day 3 (106+)", 106, 999]];
export function alphaRecord({ players, lastGraded }, pos) {
  const pool = players.filter((x) => x.pos === pos && x.pick > LATE && x.year <= lastGraded);
  const rate = (list) => ({ n: list.length, hits: list.filter((x) => x.hit).length });
  const split = (list) => ({ yes: rate(list.filter(isAlpha)), no: rate(list.filter((x) => !isAlpha(x))) });
  return { all: split(pool), ranges: RANGES.map(([label, a, b]) => ({ label, ...split(pool.filter((x) => x.pick >= a && x.pick <= b)) })) };
}

// Why a score deserves a second look before acting on it.
export function cautions(x, thisClass) {
  const out = [];
  if (isStaying(x.note)) out.push(`Not in the ${thisClass} draft`);
  if (x.games < 15) out.push(`Only ${x.games} college games to judge`);
  const last = x.seasons[x.seasons.length - 1];
  if (last && last.gp < 7) out.push(`Only ${last.gp} games in his last season`);
  if (x.estimated) out.push("Some seasons came against smaller schools");
  if (x.unranked && x.year === thisClass) out.push("Not projected to be drafted right now");
  if (x.traits.filter((t) => t.value == null).length >= 2) out.push("Missing data on two or more traits");
  return out;
}
