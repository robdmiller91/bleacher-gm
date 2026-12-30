// Dynasty Nerds write-ups for a prospect, read from his profile page on dynastynerds.com
// (https://www.dynastynerds.com/player/<slug>/). Each take is one mock-draft pick or big-board rank
// with the writer's note on it. They're fetched when a prospect is opened (app/api/dn-takes) and
// shown credited, with links back; nothing is stored in this repo.

export const DN_BASE = "https://www.dynastynerds.com";
export const dnProfileUrl = (slug) => `${DN_BASE}/player/${slug}/`;

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", middot: "·", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…", rsaquo: "›" };
const decode = (s) =>
  String(s || "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, k) => ENTITIES[k.toLowerCase()] ?? m);
const text = (html) => decode(String(html || "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")).replace(/[ \t]+/g, " ").trim();

const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
const isoDate = (s) => {
  const m = /([A-Z][a-z]{2})[a-z]* (\d{1,2}), (\d{4})/.exec(s || "");
  return m && MONTHS[m[1]] != null ? new Date(Date.UTC(Number(m[3]), MONTHS[m[1]], Number(m[2]))).toISOString().slice(0, 10) : null;
};

// [{ spot: "1.02" | "#5", kind: "mock" | "board", board, boardUrl, writer, date, paragraphs: [..] }], newest first.
export function parseTakes(html) {
  const out = [];
  for (const b of String(html || "").split('<div class="pp-take">').slice(1)) {
    const spot = text(/class="pp-take-spot">([\s\S]*?)<\/span>/.exec(b)?.[1]);
    const boardM = /class="pp-take-board"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/.exec(b) || /class="pp-take-board"[^>]*>([\s\S]*?)<\//.exec(b);
    const by = text(/class="pp-take-by">([\s\S]*?)<\/span>/.exec(b)?.[1]);
    const body = /class="pp-take-text">([\s\S]*?)<\/div>/.exec(b)?.[1] || "";
    const paragraphs = (body.match(/<p[\s>][\s\S]*?<\/p>/g) || [body]).map(text).filter(Boolean);
    if (!paragraphs.length) continue;
    const [, verb, writer] = /^(Picked|Ranked) by (.+?)\s*·/.exec(by) || [];
    const boardUrl = boardM?.length === 3 ? decode(boardM[1]) : null;
    out.push({
      spot,
      kind: verb === "Ranked" ? "board" : "mock",
      board: text(boardM?.length === 3 ? boardM[2] : boardM?.[1]),
      boardUrl: boardUrl && boardUrl.startsWith(DN_BASE) ? boardUrl : null,
      writer: writer || text(by),
      date: isoDate(by),
      paragraphs,
    });
  }
  return out.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
}

// Name key that survives "Mark Fletcher Jr." vs "Mark Fletcher" and "Trey'Dez" vs "Trey’Dez".
export const dnKey = (name) =>
  String(name || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[.'’]/g, "")
    .replace(/\b(jr|sr|ii|iii|iv|v)\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();

// Dynasty Nerds' page slug for a player: from public/data/dynastynerds_ids.csv (keyed by dnKey) when
// listed, since some carry an id suffix (austin-simmons-24001); otherwise the name as they write slugs.
export function dnSlug(name, ids = {}) {
  if (ids[dnKey(name)]) return ids[dnKey(name)];
  return String(name || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\./g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
