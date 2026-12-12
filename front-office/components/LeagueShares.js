"use client";

// Every team's share of the league: value share (all players and picks) and starter share (the value
// in its best possible lineup). Given `after` (teams) and `afterPlayers` from a set of moves (a trade,
// a Roster Lab sandbox, a mock draft), each share shows its change in percentage points and rank.

import { Img } from "./ui";
import { shareOf, starterValueTotals } from "@/lib/model";

function sharesFor(teams, players, rosterPositions) {
  const value = Object.fromEntries(teams.map((t) => [t.rosterId, t.totalValue || 0]));
  const starter = starterValueTotals(teams, players, rosterPositions);
  return Object.fromEntries(teams.map((t) => [t.rosterId, { value: shareOf(value, t.rosterId), starter: shareOf(starter, t.rosterId) }]));
}

function ShareCell({ now, aft, max, color }) {
  const shown = aft || now;
  const d = aft ? aft.pct - now.pct : 0;
  const moved = aft && Math.abs(d) >= 0.05;
  return (
    <td style={{ minWidth: 170 }}>
      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
        <div className="bar-track" style={{ flex: 1, position: "relative" }}>
          {moved && <div className="bar-fill" style={{ position: "absolute", top: 0, left: 0, width: `${(now.pct / max) * 100}%`, background: color, opacity: 0.3 }} />}
          <div className="bar-fill" style={{ position: "relative", width: `${(shown.pct / max) * 100}%`, background: color }} />
        </div>
        <b style={{ width: 44, textAlign: "right" }}>{shown.pct.toFixed(1)}%</b>
        <span className="muted small" style={{ width: 30 }}>#{shown.rank}</span>
      </div>
      {moved && (
        <div className="small" style={{ textAlign: "right" }}>
          <span className={d > 0 ? "up" : "down"}>{d > 0 ? "+" : "−"}{Math.abs(d).toFixed(1)} pts</span>
          {aft.rank !== now.rank && <span className="muted"> · was #{now.rank}</span>}
        </div>
      )}
    </td>
  );
}

export default function LeagueShares({ data, after, afterPlayers, highlight = [], title = "League Share", note, onSelect, style }) {
  const rp = data.league.rosterPositions;
  const now = sharesFor(data.teams, data.players, rp);
  const aft = after && afterPlayers ? sharesFor(after, afterPlayers, rp) : null;
  const rows = data.teams
    .map((t) => ({ t, now: now[t.rosterId], aft: aft?.[t.rosterId] || null }))
    .sort((a, b) => (b.aft || b.now).value.pct - (a.aft || a.now).value.pct);
  const max = Math.max(1, ...rows.flatMap((r) => [r.now.value.pct, r.now.starter.pct, r.aft?.value.pct || 0, r.aft?.starter.pct || 0])) * 1.05;
  const marked = new Set(highlight);
  return (
    <div className="card" style={{ marginTop: "1rem", ...style }}>
      <div className="card-title">
        <h3>{title}</h3>
        <span className="muted small">{aft ? "after these moves · faded bar = now" : "every team"}</span>
      </div>
      <div className="table-wrap">
        <table className="t">
          <thead>
            <tr>
              <th>Team</th>
              <th><span style={{ color: "#ea580c" }}>●</span> Value share</th>
              <th><span style={{ color: "#7c3aed" }}>●</span> Starter share</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const hl = marked.has(r.t.rosterId);
              return (
                <tr key={r.t.rosterId} onClick={onSelect ? () => onSelect(r.t.rosterId) : undefined} style={onSelect ? { cursor: "pointer" } : undefined}>
                  <td style={hl ? { background: "var(--accent-soft)" } : undefined}>
                    <span style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
                      <Img src={r.t.avatar} className="st-avatar" />
                      <span>
                        <b>{r.t.name}</b>{r.t.rosterId === data.me ? <span className="chip accent" style={{ marginLeft: 6 }}>You</span> : null}
                      </span>
                    </span>
                  </td>
                  <ShareCell now={r.now.value} aft={r.aft?.value} max={max} color="#ea580c" />
                  <ShareCell now={r.now.starter} aft={r.aft?.starter} max={max} color="#7c3aed" />
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small" style={{ marginBottom: 0 }}>
        Value share is each team's slice of all the dynasty value in the league (players and picks). Starter share counts only each team's best possible starting lineup, so it measures weekly firepower and leaves out bench depth and picks.
        {note ? ` ${note}` : ""}
      </p>
    </div>
  );
}
