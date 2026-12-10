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

// Dynasty value (across) against points per game (up), every team in the league.
export function ValueProductionChart({ report, teamId }) {
  const { rows, midV, midP } = report;
  const pts = rows.filter((r) => r.ppg != null);
  const me = rows.find((r) => r.t.rosterId === teamId);
  if (pts.length < 2) return <div className="empty">This fills in once the season has a couple of weeks of scores.</div>;
  const W = 600;
  const H = 300;
  const pad = { l: 44, r: 16, t: 16, b: 30 };
  const vs = rows.map((r) => r.value);
  const ps = pts.map((r) => r.ppg);
  const [v0, v1] = [Math.min(...vs) * 0.92, Math.max(...vs) * 1.05];
  const [p0, p1] = [Math.min(...ps) - 4, Math.max(...ps) + 4];
  const x = (v) => pad.l + ((v - v0) / (v1 - v0 || 1)) * (W - pad.l - pad.r);
  const y = (p) => H - pad.b - ((p - p0) / (p1 - p0 || 1)) * (H - pad.t - pad.b);
  const corner = [
    ["fragile", pad.l + 6, pad.t + 12, "start"],
    ["dominant", W - pad.r - 6, pad.t + 12, "end"],
    ["rebuild", pad.l + 6, H - pad.b - 8, "start"],
    ["future", W - pad.r - 6, H - pad.b - 8, "end"],
  ];
  const q = me ? QUADRANTS[me.quad] : null;
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Dynasty value against points per game, by team">
        <rect x={pad.l} y={pad.t} width={W - pad.l - pad.r} height={H - pad.t - pad.b} fill="none" stroke="var(--border)" rx="8" />
        <line x1={x(midV)} x2={x(midV)} y1={pad.t} y2={H - pad.b} stroke="var(--border)" strokeDasharray="4 5" />
        <line x1={pad.l} x2={W - pad.r} y1={y(midP)} y2={y(midP)} stroke="var(--border)" strokeDasharray="4 5" />
        {corner.map(([k, cx, cy, anchor]) => (
          <text key={k} x={cx} y={cy} textAnchor={anchor} fontSize="10.5" fontWeight="700" fill={QUADRANTS[k].color} opacity="0.85">
            {QUADRANTS[k].label.toUpperCase()}
          </text>
        ))}
        {[p0 + 4, midP, p1 - 4].map((p, i) => (
          <text key={i} x={pad.l - 6} y={y(p) + 4} textAnchor="end" fontSize="10" fill="var(--muted)">{p.toFixed(0)}</text>
        ))}
        <text x={pad.l} y={H - 8} fontSize="10" fill="var(--muted)">Less value</text>
        <text x={W - pad.r} y={H - 8} textAnchor="end" fontSize="10" fill="var(--muted)">More value →</text>
        {pts.filter((r) => r !== me).map((r) => (
          <circle key={r.t.rosterId} cx={x(r.value)} cy={y(r.ppg)} r="7" fill={QUADRANTS[r.quad].color} fillOpacity="0.55" stroke="var(--surface)" strokeWidth="2">
            <title>{`${r.t.name}: ${fmt(r.value)} value · ${r.ppg.toFixed(1)} pts a week · ${QUADRANTS[r.quad].label}`}</title>
          </circle>
        ))}
        {me && me.ppg != null && (
          <g>
            <circle cx={x(me.value)} cy={y(me.ppg)} r="11" fill="var(--accent)" stroke="var(--surface)" strokeWidth="3">
              <title>{`${me.t.name}: ${fmt(me.value)} value · ${me.ppg.toFixed(1)} pts a week`}</title>
            </circle>
            <text x={x(me.value)} y={y(me.ppg) - 16} textAnchor="middle" fontSize="11.5" fontWeight="800" fill="var(--text)">{me.t.name}</text>
          </g>
        )}
      </svg>
      {q && (
        <p className="small" style={{ marginBottom: 0 }}>
          <b style={{ color: q.color }}>{q.label}.</b> <span className="muted">{q.note}. Lines mark the league medians ({fmt(midV)} value, {midP.toFixed(1)} points a week).</span>
        </p>
      )}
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
