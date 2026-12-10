import { parseCsv } from "@/lib/model";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Dynasty values on the day of each trade, and today, from DynastyProcess's open data
// (github.com/dynastyprocess/data, GPL-3.0). Its values.csv is re-published about weekly and every
// version stays in the repo's history, so a trade is priced with the newest version from on or before
// its date. Using one source for both "then" and "today" keeps the comparison like for like.
//
// POST { sf, items: [{ key, date, players: [{ id, name, pos }], picks: [{ season, round, tier, became: { name, pos } }] }] }
// -> { today: "2026-12-04", items: { [key]: { snap, then: { players: {id: v}, picks: [v] }, now: { players: {id: v}, picks: [v] } } } }

const REPO = "dynastyprocess/data";
const FILE = "files/values.csv";
const DAY = 86400;

const gh = (url, seconds) =>
  fetch(url, {
    next: { revalidate: seconds },
    headers: {
      "User-Agent": "bleacher-gm",
      Accept: "application/vnd.github+json",
      ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
    },
  });

// Every published version of values.csv back to `since` (ms), newest first: [{ sha, date }].
async function versions(since) {
  const out = [];
  for (let page = 1; page <= 6; page++) {
    const res = await gh(`https://api.github.com/repos/${REPO}/commits?path=${FILE}&per_page=100&page=${page}`, DAY / 4);
    if (!res.ok) break;
    const list = await res.json();
    if (!Array.isArray(list) || !list.length) break;
    for (const c of list) out.push({ sha: c.sha, date: Date.parse(c.commit?.committer?.date || c.commit?.author?.date) });
    if (out[out.length - 1].date <= since) break;
  }
  return out;
}

const norm = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[.'’`-]/g, "")
    .replace(/\b(jr|sr|ii|iii|iv|v)\b/g, "")
    .replace(/[^a-z]/g, "");

const ROUND = { 1: "1st", 2: "2nd", 3: "3rd", 4: "4th", 5: "5th" };

// One version of the file, as lookups for players (by name and position) and picks.
async function snapshot(ref, sf) {
  const res = await fetch(`https://raw.githubusercontent.com/${REPO}/${ref}/${FILE}`, { next: { revalidate: ref === "master" ? DAY / 4 : 30 * DAY } });
  if (!res.ok) return null;
  const rows = parseCsv(await res.text());
  const col = sf ? "value_2qb" : "value_1qb";
  const byName = {};
  const picks = {};
  let date = "";
  for (const r of rows) {
    const v = Number(r[col]) || 0;
    date = date || r.scrape_date || "";
    if (r.pos === "PICK") {
      picks[r.player] = v;
      continue;
    }
    (byName[norm(r.player)] = byName[norm(r.player)] || []).push({ pos: r.pos, v });
  }
  const player = (name, pos) => {
    const list = byName[norm(name)];
    if (!list) return null;
    return (list.find((x) => x.pos === pos) || (list.length === 1 ? list[0] : null))?.v ?? null;
  };
  // A pick by season and round: the tier ("2027 Early 1st") when given, then the round ("2027 1st"),
  // then that draft's slot prices averaged ("2026 Pick 1.01"…), then the furthest season listed.
  const pick = (season, round, tier) => {
    const word = ROUND[round] || `${round}th`;
    if (tier && picks[`${season} ${tier} ${word}`] != null) return picks[`${season} ${tier} ${word}`];
    if (picks[`${season} ${word}`] != null) return picks[`${season} ${word}`];
    const slots = Object.entries(picks).filter(([k]) => k.startsWith(`${season} Pick ${round}.`)).map(([, v]) => v);
    if (slots.length) return Math.round(slots.reduce((a, b) => a + b, 0) / slots.length);
    const later = Object.keys(picks)
      .map((k) => k.match(new RegExp(`^(\\d{4}) ${word}$`)))
      .filter(Boolean)
      .map((m) => Number(m[1]))
      .sort((a, b) => b - a);
    return later.length && season > later[0] ? picks[`${later[0]} ${word}`] : null;
  };
  return { date, player, pick };
}

export async function POST(req) {
  try {
    const { sf = false, items = [] } = await req.json();
    const dated = items.filter((x) => x && x.key && x.date);
    const since = Math.min(...dated.map((x) => x.date), Date.now());
    const [list, today] = await Promise.all([versions(since), snapshot("master", sf)]);
    if (!today) return Response.json({ error: "DynastyProcess values are unavailable right now." }, { status: 502 });

    // Load each needed version once.
    const shaFor = (date) => list.find((v) => v.date <= date)?.sha || null;
    const shas = [...new Set(dated.map((x) => shaFor(x.date)).filter(Boolean))];
    const snaps = Object.fromEntries(await Promise.all(shas.map(async (sha) => [sha, await snapshot(sha, sf)])));

    const price = (snap, item, current) => ({
      players: Object.fromEntries(item.players.map((p) => [p.id, snap.player(p.name, p.pos)])),
      picks: item.picks.map((k) =>
        current && k.became ? snap.player(k.became.name, k.became.pos) : snap.pick(Number(k.season), Number(k.round), current ? k.tier : null),
      ),
    });
    const out = {};
    for (const item of dated) {
      const snap = snaps[shaFor(item.date)];
      out[item.key] = {
        snap: snap?.date || null,
        then: snap ? price(snap, item, false) : null,
        now: price(today, item, true),
      };
    }
    return Response.json({ today: today.date, items: out }, { headers: { "Cache-Control": "private, max-age=3600" } });
  } catch (e) {
    return Response.json({ error: String(e?.message || e) }, { status: 500 });
  }
}
