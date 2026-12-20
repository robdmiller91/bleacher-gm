"use client";

// Team report cards for the Blueprint page (calculations in lib/teamReport.js).

import { useApp } from "./AppShell";
import { Icon } from "./ui";
import { POS_VAR, fmt, ordinal } from "@/lib/model";
import { QUADRANTS } from "@/lib/teamReport";

const signed = (v, digits = 0) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(digits)}`;

function OddsStat({ icon, label, value, sub }) {
  return (
    <div className="card stat">
      <div className="stat-icon"><Icon name={icon} /></div>
      <div>
        <div className="stat-label">{label}</div>
        <div className="stat-value">{value}{sub ? <small>{sub}</small> : null}</div>
      </div>
    </div>
  );
}

// Playoff and title odds, projected wins and finish, from the same simulation as the projected draft order.
export function SeasonOdds({ odds, team, n }) {
  if (!odds) return null;
  const pct = (v) => (v >= 99.5 ? ">99%" : v > 0 && v < 0.5 ? "<1%" : `${Math.round(v)}%`);
  return (
    <div className="stats-row" style={{ marginTop: "1rem" }}>
      <OddsStat icon="target" label="Playoff odds" value={pct(odds.playoffs)} />
      <OddsStat icon="trophy" label="Title odds" value={pct(odds.title)} />
      <OddsStat icon="chart" label="Projected wins" value={odds.wins.toFixed(1)} sub={`now ${team.wins}-${team.losses}${team.ties ? `-${team.ties}` : ""}`} />
      <OddsStat icon="league" label="Projected finish" value={ordinal(odds.finish)} sub={`of ${n}`} />
    </div>
  );
}

// Where a text label of `w` × `h` can sit beside a dot without covering another dot, another label
// or a corner heading: the first free spot of right, left, above, below and the diagonals.
const boxHit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
function placeLabels(items, taken, bounds) {
  return items.map(({ cx, cy, r, w, h }) => {
    const g = r + 4;
    const spots = [
      [cx + g, cy - h / 2], [cx - g - w, cy - h / 2], [cx - w / 2, cy - g - h], [cx - w / 2, cy + g],
      [cx + g * 0.7, cy - g * 0.7 - h], [cx - g * 0.7 - w, cy - g * 0.7 - h], [cx + g * 0.7, cy + g * 0.7], [cx - g * 0.7 - w, cy + g * 0.7],
    ];
    const inside = ([x, y]) => x >= bounds.x0 && x + w <= bounds.x1 && y >= bounds.y0 && y + h <= bounds.y1;
    const free = spots.find((s) => inside(s) && !taken.some((b) => boxHit({ x: s[0], y: s[1], w, h }, b)));
    const [x, y] = free || spots.find(inside) || spots[0];
    const box = { x, y, w, h };
    taken.push(box);
    return box;
  });
}

// What each group usually means for trading with it.
const QUAD_TRADE = {
  dominant: "Rivals for the title now and later. Least need to deal.",
  fragile: "Need to keep scoring: likely buyers of proven veterans, and may pay in picks or young players.",
  future: "The value isn't scoring yet: may buy proven starters, or hold and wait.",
  rebuild: "Low on both: likely sellers of veterans for picks and young players.",
};

// Dynasty value (across) against points per game (up), every team in the league, each one named.
export function ValueProductionChart({ report, teamId }) {
  const { rows, midV, midP } = report;
  const pts = rows.filter((r) => r.ppg != null);
  const me = rows.find((r) => r.t.rosterId === teamId);
  if (pts.length < 2) return <div className="empty">This fills in once the season has a couple of weeks of scores.</div>;
  const W = 640;
  const H = 360;
  const pad = { l: 44, r: 16, t: 30, b: 34 };
  const vs = pts.map((r) => r.value);
  const ps = pts.map((r) => r.ppg);
  // Extra room at the edges keeps dots clear of the corner headings.
  const vr = Math.max(...vs) - Math.min(...vs) || 1;
  const pr = Math.max(...ps) - Math.min(...ps) || 1;
  const [v0, v1] = [Math.min(...vs) - vr * 0.08, Math.max(...vs) + vr * 0.08];
  const [p0, p1] = [Math.min(...ps) - pr * 0.12, Math.max(...ps) + pr * 0.12];
  const x = (v) => pad.l + ((v - v0) / (v1 - v0)) * (W - pad.l - pad.r);
  const y = (p) => H - pad.b - ((p - p0) / (p1 - p0)) * (H - pad.t - pad.b);
  // Quadrant headings sit outside the plot, above and below it.
  const corner = [
    ["fragile", pad.l, pad.t - 10, "start"],
    ["dominant", W - pad.r, pad.t - 10, "end"],
    ["rebuild", pad.l, H - 10, "start"],
    ["future", W - pad.r, H - 10, "end"],
  ];
  const rankBy = (key) => Object.fromEntries([...pts].sort((a, b) => b[key] - a[key]).map((r, i) => [r.t.rosterId, i + 1]));
  const vRank = rankBy("value");
  const pRank = rankBy("ppg");
  const font = (r) => (r === me ? 11.5 : 10);
  const order = [...(me && me.ppg != null ? [me] : []), ...pts.filter((r) => r !== me)];
  const dots = order.map((r) => ({ r, cx: x(r.value), cy: y(r.ppg), rad: r === me ? 10 : 7 }));
  const taken = dots.map((d) => ({ x: d.cx - d.rad - 1, y: d.cy - d.rad - 1, w: 2 * d.rad + 2, h: 2 * d.rad + 2 }));
  const labels = placeLabels(
    dots.map((d) => ({ cx: d.cx, cy: d.cy, r: d.rad, w: d.r.t.name.length * font(d.r) * 0.58 + 2, h: font(d.r) + 2 })),
    taken,
    { x0: pad.l + 2, x1: W - pad.r - 2, y0: pad.t + 2, y1: H - pad.b - 2 },
  );
  const q = me ? QUADRANTS[me.quad] : null;
  const groups = Object.keys(QUADRANTS).map((k) => ({ k, list: pts.filter((r) => r.quad === k).sort((a, b) => b.value - a.value) }));
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Dynasty value against points per game, by team">
        <rect x={pad.l} y={pad.t} width={W - pad.l - pad.r} height={H - pad.t - pad.b} fill="none" stroke="var(--border)" rx="8" />
        <line x1={x(midV)} x2={x(midV)} y1={pad.t} y2={H - pad.b} stroke="var(--border)" strokeDasharray="4 5" />
        <line x1={pad.l} x2={W - pad.r} y1={y(midP)} y2={y(midP)} stroke="var(--border)" strokeDasharray="4 5" />
        {corner.map(([k, cx, cy, anchor]) => (
          <text key={k} x={cx} y={cy} textAnchor={anchor} fontSize="10.5" fontWeight="700" fill={QUADRANTS[k].color}>
            {QUADRANTS[k].label.toUpperCase()}
          </text>
        ))}
        <text x={(W + pad.l - pad.r) / 2} y={H - 10} textAnchor="middle" fontSize="10" fill="var(--muted)">less value ← dynasty value → more value</text>
        {[Math.min(...ps), midP, Math.max(...ps)].map((p, i) => (
          <text key={i} x={pad.l - 6} y={y(p) + 4} textAnchor="end" fontSize="10" fill="var(--muted)">{p.toFixed(0)}</text>
        ))}
        {dots.map(({ r, cx, cy, rad }, i) => {
          const mine = r === me;
          const tip = `${r.t.name}: ${fmt(r.value)} value (#${vRank[r.t.rosterId]}) · ${r.ppg.toFixed(1)} pts a week (#${pRank[r.t.rosterId]}) · ${QUADRANTS[r.quad].label}`;
          return (
            <g key={r.t.rosterId}>
              <circle cx={cx} cy={cy} r={rad} fill={mine ? "var(--accent)" : QUADRANTS[r.quad].color} fillOpacity={mine ? 1 : 0.75} stroke="var(--surface)" strokeWidth="2">
                <title>{tip}</title>
              </circle>
              <text x={labels[i].x + 1} y={labels[i].y + labels[i].h - 3} fontSize={font(r)} fontWeight={mine ? 800 : 600} fill={mine ? "var(--text)" : "var(--muted)"}>
                {r.t.name}
              </text>
            </g>
          );
        })}
      </svg>
      {q && (
        <p className="small">
          <b style={{ color: q.color }}>You: {q.label}.</b> <span className="muted">{q.note}. #{vRank[me.t.rosterId]} in value, #{pRank[me.t.rosterId]} in points a week. Lines mark the league medians ({fmt(midV)} value, {midP.toFixed(1)} points a week).</span>
        </p>
      )}
      <div className="vp-groups">
        {groups.filter((g) => g.list.length).map(({ k, list }) => (
          <div key={k}>
            <h4 style={{ color: QUADRANTS[k].color }}>{QUADRANTS[k].label} <span className="muted small">{list.length}</span></h4>
            <p className="muted small">{QUAD_TRADE[k]}</p>
            {list.map((r) => (
              <div className="list-row" key={r.t.rosterId} style={r === me ? { fontWeight: 800 } : undefined}>
                <span style={{ flex: 1, minWidth: 0 }}>{r.t.name}{r === me ? " (you)" : ""}</span>
                <span className="small" title="Dynasty value rank in the league">Value #{vRank[r.t.rosterId]}</span>
                <span className="small muted" title="Points a week and its rank in the league">{r.ppg.toFixed(1)} pts #{pRank[r.t.rosterId]}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

// Each room's value against the league average, as a bar either side of the middle.
export function BalanceCard({ rows }) {
  const max = Math.max(60, ...rows.map((r) => Math.abs(r.pct)));
  return (
    <>
      {rows.map((r) => {
        const w = (Math.min(Math.abs(r.pct), max) / max) * 50;
        const color = r.pct >= 0 ? "var(--good)" : "var(--bad)";
        return (
          <div className="bal-row" key={r.label}>
            <b style={{ color: POS_VAR[r.label === "PICKS" ? "PK" : r.label] }}>{r.label === "PICKS" ? "PK" : r.label}</b>
            <div className="bal-track">
              <i className="bal-mid" />
              <div style={{ position: "absolute", top: 0, bottom: 0, borderRadius: 999, background: color, left: r.pct >= 0 ? "50%" : `${50 - w}%`, width: `${Math.max(w, 1)}%` }} />
            </div>
            <span><b style={{ color }}>{signed(r.pct)}%</b> · {ordinal(r.rank)}</span>
          </div>
        );
      })}
      <div className="scale-labels" style={{ marginTop: "0.5rem" }}><span>← Buy here</span><span>League avg</span><span>Trade from here →</span></div>
    </>
  );
}

// Best healthy backup at each position, and whether he'd hold up as a starter.
export function BenchDepthCard({ depth, n }) {
  const { openPlayer } = useApp();
  return (
    <>
      {depth.rows.map((r) => (
        <div className="list-row" key={r.pos}>
          <span className="pos-dot" style={{ background: POS_VAR[r.pos] }}>{r.pos}</span>
          <span style={{ flex: 1, minWidth: 0 }}>
            {r.backup ? (
              <button className="plink pname" onClick={() => openPlayer(r.backup.id)}>{r.backup.name}</button>
            ) : (
              <span className="pname muted">No available backup with 2+ games</span>
            )}
            <span className="muted small" style={{ display: "block" }}>
              {r.backup ? `${r.ppg.toFixed(1)} pts a week · outscores ${Math.round(r.beats)}% of the league's starting ${r.pos}s` : ""}
              {r.backup ? " · " : ""}{r.passing} of {n} teams covered
            </span>
          </span>
          <span className="chip" style={{ color: r.covered ? "var(--good)" : "var(--bad)" }}>{r.covered ? "Startable" : "Exposed"}</span>
        </div>
      ))}
      <p className="muted small" style={{ marginBottom: 0 }}>
        Startable means the backup scores at least as well as the bottom quarter of the league's starters at that position
        (points per game this season, 2+ games; players on IR or ruled out don't count). Best lineup by points: <b>{depth.points.toFixed(1)}</b> a week.
      </p>
    </>
  );
}

// How easily this roster can make a deal without touching its lineup.
export function TradeCurrencyCard({ cur }) {
  const color = cur.score >= 7.5 ? "var(--good)" : cur.score >= 5 ? "var(--accent)" : cur.score >= 2.5 ? "#f59e0b" : "var(--bad)";
  return (
    <>
      <div className="tc-head">
        <div className="tc-score" style={{ color }}>{cur.score.toFixed(1)}<small>/10</small></div>
        <div>
          <b style={{ color }}>{cur.label} to trade from</b>
          <div className="muted small">Ranked against the rest of the league on each count below.</div>
        </div>
      </div>
      {cur.metrics.map((m) => {
        const good = m.better === "high" ? m.value >= m.avg : m.value <= m.avg;
        const show = (v) => (m.pct ? `${v.toFixed(0)}%` : m.key === "picks" || m.key === "top" || m.key === "movable" ? (Number.isInteger(v) ? v : v.toFixed(1)) : v);
        return (
          <div className="list-row" key={m.key}>
            <span style={{ flex: 1 }}>{m.label}</span>
            <b style={{ color: good ? "var(--good)" : "var(--bad)" }}>{show(m.value)}</b>
            <span className="muted small" style={{ minWidth: 92, textAlign: "right" }}>league avg {show(m.avg)}</span>
          </div>
        );
      })}
    </>
  );
}
