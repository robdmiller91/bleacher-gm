"use client";

import { PROSPECT_CLASS } from "@/lib/prospects";
import { finishLabel } from "@/lib/dynastyValue";

// How open the landing spot's position room is, from the 2026 leader's share of the team's volume
// (pass attempts for QBs, carries for RBs, targets for WRs/TEs). Shown, not scored: mock teams are
// guesses until the NFL draft.
const ROOM_CUTS = { QB: [60, 85], RB: [45, 65], WR: [20, 28], TE: [20, 28] };
const ROOM_WORDS = { QB: ["Open job", "Shaky starter", "Established starter"], RB: ["Open backfield", "Shared backfield", "Bell-cow in place"], WR: ["Open target tree", "Shared target tree", "Alpha in place"], TE: ["Open target tree", "Shared target tree", "Alpha in place"] };
const VOLUME = { QB: "pass attempts", RB: "carries", WR: "pass attempts", TE: "pass attempts" };
export function landingFit(x) {
  const t = x?.landing;
  if (!t?.leader || !Number.isFinite(t.share)) return null;
  const [a, b] = ROOM_CUTS[x.pos];
  const room = ROOM_WORDS[x.pos][t.share < a ? 0 : t.share < b ? 1 : 2];
  const volume = t.volumeRank <= 10 ? "high-volume" : t.volumeRank >= 23 ? "low-volume" : "mid-volume";
  return { room, volume, tone: t.share < a ? "good" : t.share < b ? "mid" : "bad", text: `${room} on a ${volume} offense` };
}

export default function DynastyValueCard({ x }) {
  if (!x?.dv || x.draftYear !== PROSPECT_CLASS) return null;
  const { value, market, ceiling, floor, comps } = x.dv;
  const fit = landingFit(x);
  const pct = (r) => `${Math.round(r * 100)}%`;
  return (
    <div className="card do-card">
      <div className="px-panel-head"><h3>BGM Value</h3><span>Class rank {x.rank} · {x.pos}{x.posRank}</span></div>
      <div className="do-tiles dv-tiles">
        <div>
          <small>BGM Value</small>
          <b style={{ color: "var(--good)" }}>{value.toFixed(1)}</b>
          <span>Rookie slot {x.slot} · College Score {x.college?.toFixed(1)}</span>
        </div>
        <div>
          <small>Rookie market</small>
          <b>{market.spot ? `#${market.spot}` : "Unlisted"}</b>
          <span>{market.spot ? "1QB consensus of the current rookie boards and mocks" : "Not on any current rookie board"}</span>
        </div>
        <div>
          <small>Ceiling</small>
          <b>{finishLabel(x.pos, ceiling.finish)}</b>
          <span>{pct(ceiling.rate)} of his {comps} closest past players had a top-12 season</span>
        </div>
        <div>
          <small>Floor</small>
          <b>{finishLabel(x.pos, floor.finish)}</b>
          <span>{pct(floor.rate)} avoided a bust in four NFL seasons</span>
        </div>
      </div>
      {x.dv.compList?.length > 0 && (
        <p className="small" style={{ margin: 0, padding: "0 1.1rem 0.6rem" }}>
          <span className="muted">Closest past players (best finish in 4 years): </span>
          {x.dv.compList.slice(0, 8).map((c) => `${c.name} ${c.best4 ? `${x.pos}${c.best4}` : "no finish"}`).join(" · ")}
        </p>
      )}
      <p className="muted small" style={{ margin: 0, padding: "0 1.1rem 1.1rem" }}>
        {fit
          ? <>Landing spot ({x.mockPick?.source} mock): <b className={`dv-fit ${fit.tone}`}>{fit.text}</b>. {x.landing.leader} had {x.landing.share}% of the {x.landing.team}&rsquo; {x.pos === "QB" ? "pass attempts" : x.pos === "RB" ? "carries" : "targets"} in 2026, and they rank No. {x.landing.volumeRank} in {VOLUME[x.pos]}.</>
          : "No landing spot yet: no NFL mock has him near his projected pick."}
        {" "}Value is the rookie market plus his ceiling and floor; his NFL draft slot isn&rsquo;t part of it.
      </p>
    </div>
  );
}
