// Outside rookie boards and mocks for the coming class, blended into one consensus for the mock draft.
// The snapshot in public/data/rookie_boards_<year>.csv holds every source; /api/rookie-boards refreshes
// the ones that can be read live (NFL Mock Draft Database daily, plus the newest Dynasty Nerds mock).

// To add a newer article, point the url at it; live sources refresh on their own, snapshot-only
// sources need their column in the CSV updated and `asOf` set to the date the list was read.
// A list more than STALE_DAYS old drops out of the consensus (see boardConsensus). Reading a list live
// only makes it current when the page itself updates (`daily`); the Dynasty Nerds mock is one fixed article.
export const BOARD_SOURCES = [
  { key: "nflmdd", label: "NFL Mock Draft DB", sub: "Fantasy rookie rankings · 1QB", sf: false, live: true, daily: true, asOf: "2026-11-01",
    url: "https://www.nflmockdraftdatabase.com/fantasy-rookie-rankings-2027" },
  { key: "dn", label: "Dynasty Nerds", sub: "1QB rookie mock 4.0, 4 rounds (22 Dec)", sf: false, live: false, mock: true, asOf: "2026-12-22",
    url: "https://www.dynastynerds.com/mock-draft/rookie/1qb/" },
  { key: "fbg", label: "Footballguys", sub: "SF big board v4.1 (Kashuba)", sf: true, live: false, asOf: "2026-10-28",
    url: "https://www.footballguys.com/article/2027-dynasty-rookie-rankings-big-board-v41" },
  { key: "bb1", label: "The Big Board", sub: "1QB rookie rankings (11 Dec)", sf: false, live: false, asOf: "2026-12-11",
    url: "https://www.thebigboard.gg/dynasty/rookie-rankings-2027" },
  { key: "bbsf", label: "The Big Board", sub: "SF rookie rankings (11 Dec)", sf: true, live: false, asOf: "2026-12-11",
    url: "https://www.thebigboard.gg/dynasty/rookie-rankings-2027" },
  { key: "clutch", label: "Clutch Dynasty", sub: "SF rookie rankings (11 Dec)", sf: true, live: false, asOf: "2026-12-11",
    url: "https://clutchdynastyco.com/rookie-rankings/2027/" },
  { key: "ftp", label: "FantasyTrade Pro", sub: "SF rookie rankings (2 Dec)", sf: true, live: false, asOf: "2026-12-02",
    url: "https://fantasytrade.pro/dynasty-rookie-rankings/" },
  // A 1QB mock by its own label, though it takes QBs a little early (two in round 1 as of 13 Dec: Carr 1.03, Mestemaker 1.04; five on 29 Nov). Counted
  // as 1QB so 1QB drafts have a current QB view beyond The Big Board, which has no QB in its top 12.
  { key: "dw", label: "Dynasty Wolf", sub: "1QB rookie mock, 2 rounds (13 Dec)", sf: false, live: false, mock: true, asOf: "2026-12-13",
    url: "https://dynastywolf.com/2027-dynasty-rookie-mock-draft" },
  { key: "rb", label: "RotoBaller", sub: "1QB rookie mock, 2 rounds (18 Nov)", sf: false, live: false, mock: true, asOf: "2026-11-18",
    url: "https://www.rotoballer.com/2027-fantasy-football-rookie-mock-draft-1qb/1995740" },
  // Built for superflex with TE premium, so its tight ends go a little earlier than a plain SF board's.
  { key: "dnsf", label: "Dynasty Nerds", sub: "SF/TEP rookie mock 4.0, 4 rounds (24 Nov)", sf: true, live: false, mock: true, asOf: "2026-11-24",
    url: "https://www.dynastynerds.com/mock/2027-superflex-rookie-mock-draft-4-0/" },
  // YouTube video "NEW 2027 Dynasty Rookie Mock Draft + Landing Spots"; four QBs in round 1, so superflex.
  { key: "dd", label: "Dynasty Domain", sub: "SF rookie mock, 2 rounds (YouTube, 24 Dec)", sf: true, live: false, mock: true, asOf: "2026-12-24",
    url: "https://www.youtube.com/results?search_query=Dynasty+Domain+2027+dynasty+rookie+mock+draft" },
];
// The NFL consensus big board: real-draft rank for everyone, and the source of the IDP pool.
export const NFL_BOARD_URL = "https://www.nflmockdraftdatabase.com/big-boards/2027/consensus-big-board-2027";

const ent = (s) =>
  s.replace(/&#39;|&#8217;|&rsquo;/g, "'").replace(/&#8220;|&#8221;|&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

// NFL Mock Draft Database lists one player per card, in rank order, each linking to /players/<year>/.
export function parseNflmdd(html) {
  const out = [];
  const parts = html.split(/href="\/players\/\d{4}\/[^"]*">/).slice(1);
  for (const chunk of parts) {
    const name = ent(chunk.slice(0, chunk.indexOf("<")));
    const pos = (chunk.match(/>\s*([A-Z]{1,4})\s*<\/span>/) || [])[1];
    const school = (chunk.match(/text-sm text-gray-500[^"]*">\s*([^<\s][^<]*)</) || chunk.match(/\/colleges\/[^"]*">\s*([^<\s][^<]*)</) || [])[1];
    const bb = (chunk.match(/BB #(\d+)/) || [])[1];
    if (name && pos) out.push({ rank: out.length + 1, name, pos, school: school ? ent(school) : "", bb: bb ? Number(bb) : null });
  }
  return out;
}

// Dynasty Nerds mocks are a table: pick | player | pos | school | drafter.
export function parseDynastyNerds(html) {
  const out = [];
  const re = /<tr><td>(\d+)\.(\d+)<\/td><td>([^<]+)<\/td><td>([A-Z]{1,3})<\/td><td>([^<]*)<\/td>/g;
  let m;
  while ((m = re.exec(html))) {
    out.push({ rank: out.length + 1, name: ent(m[3]).replace(/\s*"[^"]*"\s*/, " "), pos: m[4], school: ent(m[5]) });
  }
  return out;
}

// Nicknames some boards use in place of the given name.
const ALIAS = { "daylan smothers": "hollywood smothers", "deshaun bishop": "desean bishop", "jaheim white": "jahiem white", "ryan williams": "ryan coleman williams", "colin dixon": "collin dixon" };
const SUFFIX = /\b(jr|sr|ii|iii|iv|v)\b\.?/g;
// Name key that survives "Mark Fletcher" vs "Mark Fletcher Jr." and "C.J." vs "CJ".
export const boardKey = (name) => {
  const k = String(name || "").toLowerCase().replace(/[.'’]/g, "").replace(/"[^"]*"/g, "").replace(SUFFIX, "").replace(/[^a-z]+/g, " ").trim();
  return ALIAS[k] || k;
};

// Merge snapshot rows with live lists: a live list replaces that source's column, and the live NFL
// big board replaces the snapshot's NFL rank. Deep names from the long NFL Mock Draft DB list only
// join the pool if they rank inside DEEP_CUTOFF.
// Returns [{ key, name, pos, school, nfl, ranks: { source: rank } }].
const DEEP_CUTOFF = 150;
export function mergeBoards(snapshot, live = {}, nflBoard = []) {
  const byKey = {};
  const row = (name, pos, school) => {
    const k = boardKey(name);
    if (!byKey[k]) byKey[k] = { key: k, name, pos, school, nfl: null, ranks: {} };
    return byKey[k];
  };
  for (const r of snapshot) {
    if (!r.Player) continue;
    const x = row(r.Player, r.Position, r.School || "");
    x.nfl = Number(r["NFL Board"]) || null;
    for (const s of BOARD_SOURCES) if (!live[s.key]?.length && Number(r[s.key])) x.ranks[s.key] = Number(r[s.key]);
  }
  for (const [key, list] of Object.entries(live)) {
    for (const p of list || []) {
      if (!byKey[boardKey(p.name)] && p.rank > DEEP_CUTOFF) continue;
      const x = row(p.name, p.pos, p.school);
      x.ranks[key] = p.rank;
      if (p.bb) x.nfl = p.bb;
    }
  }
  for (const p of nflBoard) if (byKey[boardKey(p.name)]) byKey[boardKey(p.name)].nfl = p.rank;
  const out = Object.values(byKey);
  // Which sources came in live this time, so boardConsensus treats them as current.
  out.liveKeys = Object.keys(live).filter((k) => live[k]?.length);
  return out;
}

// Lists older than this can't see late risers (Jackson Harris went from unranked to a top-10 rookie
// pick in November), and a missing name counts as "below everyone listed", so they'd bury him.
const STALE_DAYS = 21;
const isFresh = (s, liveKeys = [], now = Date.now()) =>
  (s.daily && liveKeys.includes(s.key)) || !s.asOf || now - Date.parse(`${s.asOf}T00:00:00Z`) <= STALE_DAYS * 864e5;

// One consensus order for the format. Sources built for the format count fully; the other format
// counts half, and never for QBs, whose value swings the most between 1QB and superflex.
// A player missing from a short list is assumed to rank below everyone on it, unless most of the
// current lists rank him: then the gap is an omission, not a verdict, and is skipped. (The Big Board
// leaves out both Jackson Harris and Reed Harris; three other lists have Jackson top 8.)
// Only current lists set the order; a player only the stale lists have still gets a place, behind
// everyone a current list ranks. (If every list has gone stale, the stale lists set the order.)
export function boardConsensus(rows, sf) {
  const len = {};
  for (const r of rows) for (const [k, v] of Object.entries(r.ranks)) len[k] = Math.max(len[k] || 0, v);
  const fresh = BOARD_SOURCES.filter((s) => isFresh(s, rows.liveKeys));
  const stale = BOARD_SOURCES.filter((s) => !fresh.includes(s));
  // A list for the other format puts a different number of QBs ahead of everyone else (a superflex
  // board has 6-8 QBs in its top 25, a 1QB board one or two), so its rank for a non-QB is translated:
  // drop the QBs that list has ahead of him, then add back as many as this format's lists take by then.
  // Without it, Trey'Dez Green (9th on the current 1QB lists) fell to 12th in a 1QB mock.
  const qbsAhead = {};
  const curve = {};
  for (const s of BOARD_SOURCES) {
    const order = rows.filter((r) => r.ranks[s.key] != null).sort((a, b) => a.ranks[s.key] - b.ranks[s.key]);
    let q = 0;
    qbsAhead[s.key] = {};
    curve[s.key] = [0];
    for (const r of order) {
      qbsAhead[s.key][r.key] = q;
      if (r.pos === "QB") q++;
      else curve[s.key].push(q);
    }
  }
  const ownLists = (sources) => sources.filter((s) => s.sf === sf && curve[s.key].length > 1);
  const qbsBy = (n, lists) =>
    lists.reduce((t, s) => t + curve[s.key][Math.min(Math.round(n), curve[s.key].length - 1)], 0) / lists.length;
  const translate = (r, s, own) => {
    const rank = r.ranks[s.key];
    if (s.sf === sf || r.pos === "QB" || !own.length) return rank;
    const n = rank - qbsAhead[s.key][r.key];
    return n + qbsBy(n, own);
  };
  const scoreWith = (r, sources) => {
    const own = ownLists(sources);
    const present = sources.map((s) => r.ranks[s.key]).filter((v) => v != null);
    if (!present.length) return Infinity;
    const avg = present.reduce((a, b) => a + b, 0) / present.length;
    const listed = sources.filter((s) => len[s.key]);
    const onMost = present.length * 2 > listed.length;
    let sum = 0;
    let w = 0;
    for (const s of listed) {
      if (onMost && r.ranks[s.key] == null) continue;
      const weight = s.sf === sf ? 1 : r.pos === "QB" ? 0 : 0.5;
      if (!weight) continue;
      const rank = r.ranks[s.key] != null ? translate(r, s, own) : Math.max(len[s.key] + 1, avg);
      sum += rank * weight;
      w += weight;
    }
    return w ? sum / w : avg;
  };
  const scored = rows.map((r) => {
    const now = scoreWith(r, fresh);
    return { ...r, score: now < Infinity ? now : 100000 + scoreWith(r, stale) };
  });
  return scored
    .filter((r) => r.score < Infinity)
    .sort((a, b) => a.score - b.score)
    .map((r, i) => ({ ...r, cons: i + 1 }));
}
