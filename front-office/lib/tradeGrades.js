// Trade grades: what each side of every league trade was worth on the day it was made, and today,
// priced by /api/trade-values (DynastyProcess values, one source for both). Pure functions.

// The request body for /api/trade-values: every player and pick in every trade. Picks used in a
// draft since are valued today as the player they became; future picks carry their projected tier.
export function tradeValueItems(trades, pickBecame, data) {
  return trades.map((t) => ({
    key: t.id,
    date: t.created,
    players: t.sides.flatMap((s) => s.players.map((p) => ({ id: p.id, name: data.players[p.id]?.name || p.name, pos: data.players[p.id]?.pos || p.pos }))),
    picks: t.sides.flatMap((s) =>
      s.picks.map((k) => {
        const became = pickBecame?.[`${k.season}-${k.round}-${k.original}`];
        const future = data.picks.find((x) => x.id === `pk-${k.season}-${k.round}-${k.original}`);
        return {
          season: k.season,
          round: k.round,
          tier: future?.tier || null,
          became: became ? { name: data.players[became.id]?.name || became.name, pos: data.players[became.id]?.pos || "" } : null,
        };
      }),
    ),
  }));
}

// Per trade: each side's haul then and now, what it sent, and the verdict at each point.
// A side "sent" what the other side received (in a three-team trade, what came from it).
// The winning margin is net value as a share of all the value that side moved (received + sent),
// so it runs from −100% to +100% and a lopsided small deal can't dwarf everything else.
export function gradeTrades(trades, values) {
  const out = {};
  for (const t of trades) {
    const v = values?.items?.[t.id];
    if (!v?.now) continue;
    let pi = 0;
    const assets = t.sides.map((s) => {
      const list = [
        ...s.players.map((p) => ({ kind: "player", id: p.id, from: p.from, then: v.then?.players?.[p.id] ?? null, now: v.now.players?.[p.id] ?? null })),
        ...s.picks.map((k) => {
          const i = pi++;
          return { kind: "pick", k, from: k.from, then: v.then?.picks?.[i] ?? null, now: v.now.picks?.[i] ?? null };
        }),
      ];
      return list;
    });
    const sum = (list, when) => list.reduce((a, x) => a + (x[when] || 0), 0);
    const sides = t.sides.map((s, i) => {
      const sentList = t.sides.flatMap((o, j) => (j === i ? [] : assets[j].filter((x) => t.sides.length === 2 || x.from === s.nameThen)));
      const side = { ownerId: s.ownerId, name: s.nameThen, assets: assets[i] };
      for (const when of ["then", "now"]) {
        side[when] = { got: sum(assets[i], when), sent: sum(sentList, when) };
        side[when].net = side[when].got - side[when].sent;
      }
      return side;
    });
    const verdict = (when) => {
      if (!sides.every((s) => s[when])) return null;
      const best = [...sides].sort((a, b) => b[when].net - a[when].net)[0];
      const moved = best[when].got + best[when].sent;
      const pct = moved ? (best[when].net / moved) * 100 : null;
      return { winner: best.ownerId, name: best.name, pct, even: pct != null && Math.abs(pct) < 5 };
    };
    out[t.id] = { snap: v.snap, sides, then: v.then ? verdict("then") : null, now: verdict("now") };
  }
  return out;
}

// Who is winning the trade market: each manager's net value across all their trades, as a share of
// all the value they moved (received + sent), at the time of each trade and today.
export function tradeMarket(trades, graded) {
  const by = {};
  for (const t of trades) {
    const g = graded[t.id];
    if (!g) continue;
    for (const s of g.sides) {
      if (!s.ownerId) continue;
      const m = (by[s.ownerId] = by[s.ownerId] || { ownerId: s.ownerId, name: s.name, trades: 0, then: { got: 0, sent: 0 }, now: { got: 0, sent: 0 } });
      m.trades += 1;
      for (const when of ["then", "now"]) {
        if (!s[when] || (when === "then" && !g.then)) continue;
        m[when].got += s[when].got;
        m[when].sent += s[when].sent;
      }
    }
  }
  return Object.values(by).map((m) => ({
    ...m,
    pctThen: m.then.got + m.then.sent ? ((m.then.got - m.then.sent) / (m.then.got + m.then.sent)) * 100 : null,
    pctNow: m.now.got + m.now.sent ? ((m.now.got - m.now.sent) / (m.now.got + m.now.sent)) * 100 : null,
  }));
}
