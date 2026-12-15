"use client";

// Alpha Finder tab on the Prospects page (data and method: lib/alpha.js, scripts/alpha_finder.py).

import { Fragment, useEffect, useMemo, useState } from "react";
import { ALPHA_LINE, HIT_LABEL, LATE, alphaRecord, cautions, isAlpha, loadAlpha } from "@/lib/alpha";

const share = (v) => (v == null ? "—" : `${(v * 100).toFixed(0)}%`);
const dec = (v) => (v == null ? "—" : v.toFixed(2));
const whole = (v) => (v == null ? "—" : v.toLocaleString());
const rate = ({ hits, n }) => (n ? `${Math.round((hits / n) * 100)}%` : "—");
const tone = (p) => (p == null ? "var(--muted)" : p >= ALPHA_LINE ? "var(--good)" : p >= 33 ? "var(--pk)" : "var(--bad)");

function result(x, lastGraded) {
  if (x.pos === "QB" && (x.hit || x.top12)) return `Best finish QB${x.best}${x.top12 > 1 ? ` · ${x.top12} top-12 seasons` : ""}`;
  if (x.pos !== "QB" && (x.hit || x.top24)) return `Best finish ${x.pos}${x.best}${x.top24 > 1 ? ` · ${x.top24} top-24 seasons` : ""}`;
  return x.year > lastGraded ? "Too early" : x.best ? `Best finish ${x.pos}${x.best}` : "No NFL finish";
}

function Record({ data, pos }) {
  const r = alphaRecord(data, pos);
  return (
    <div className="card" style={{ marginBottom: "1rem" }}>
      <div className="card-title">
        <h3>Does it work?</h3>
        <span className="muted small">{pos}s drafted after round 1, 2009–{data.lastGraded}</span>
      </div>
      <div className="table-wrap">
        <table className="t">
          <thead>
            <tr><th>Had a {HIT_LABEL[pos]} in his first 3 years</th><th className="c">Alpha tag</th><th className="c">No tag</th></tr>
          </thead>
          <tbody>
            {[{ label: "All later-round picks", ...r.all }, ...r.ranges].map((x, i) => (
              <tr key={x.label}>
                <td>{i ? x.label : <b>{x.label}</b>}</td>
                <td className="c"><b className="up">{rate(x.yes)}</b> <span className="muted small">{x.yes.hits} of {x.yes.n}</span></td>
                <td className="c">{rate(x.no)} <span className="muted small">{x.no.hits} of {x.no.n}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small" style={{ marginBottom: 0 }}>
        Each past player is scored without using his own draft class. Most tagged players still miss, and some stars never get the tag ({pos === "QB" ? "Kirk Cousins and Nick Foles" : "Puka Nacua and Tyreek Hill"} didn&apos;t).
        {pos === "TE" ? " The tight end result is the least certain: in our tests it could still be chance." : ""}
        {pos === "QB" ? ` Only ${r.all.yes.hits + r.all.no.hits} later-round QBs have hit, so treat this as a rough guide. It favors runners and can miss pure pocket passers.` : ""}
      </p>
    </div>
  );
}

function Detail({ x, data, canOpen, onOpen }) {
  const rb = x.pos === "RB";
  const qb = x.pos === "QB";
  const notes = cautions(x, data.thisClass);
  return (
    <div style={{ whiteSpace: "normal", padding: "0.4rem 0 0.8rem" }}>
      <div className="alpha-detail">
        <div>
          <h4>Traits</h4>
          {x.traits.map((t) => (
            <div className="alpha-trait" key={t.key} title={t.note}>
              <span>{t.label}</span>
              <div className="bar-track"><div className="bar-fill" style={{ width: `${Math.max(3, t.p ?? 0)}%`, background: tone(t.p) }} /></div>
              <b>{t.value == null ? "—" : t.fmt(t.value)}</b>
            </div>
          ))}
          <p className="muted small">Bars compare him with past later-round {x.pos}s: a full bar is the best. Hover for what each one means.</p>
        </div>
        <div style={{ minWidth: 0 }}>
          <h4>Year by year in college</h4>
          <div className="table-wrap">
            <table className="t">
              <thead>
                {qb ? (
                  <tr>
                    <th>Year</th><th className="c">Games</th><th className="c">Comp–Att</th><th className="c">Pass yds</th><th className="c">TD</th><th className="c">INT</th>
                    <th className="c" title="ESPN Total QBR, 0 to 100">QBR</th><th className="c">Rush yds</th><th className="c">Rush TD</th>
                  </tr>
                ) : <tr>
                  <th>Year</th><th className="c">Games</th>
                  {rb && <><th className="c">Carries</th><th className="c">Rush yds</th></>}
                  <th className="c">Catches</th><th className="c">Rec yds</th><th className="c">TD</th>
                  <th className="c" title="Share of team targets in games he played">Targets</th>
                  <th className="c" title={rb ? "Share of team scrimmage yards" : "Share of team receiving yards"}>{rb ? "Offense" : "Yards"}</th>
                  <th className="c" title="Receiving yards per team pass">Yds/pass</th>
                  {!rb && <th className="c" title="Share of games he led the team in receiving yards">Led team</th>}
                </tr>}
              </thead>
              <tbody>
                {x.seasons.map((s) => qb ? (
                  <tr key={s.season}>
                    <td>{s.season}</td><td className="c">{whole(s.gp)}</td><td className="c">{whole(s.cmp)}–{whole(s.att)}</td><td className="c">{whole(s.py)}</td>
                    <td className="c">{whole(s.ptd)}</td><td className="c">{whole(s.pint)}</td><td className="c"><b>{s.qbr == null ? "—" : s.qbr.toFixed(0)}</b></td>
                    <td className="c">{whole(s.ruy)}</td><td className="c">{whole(s.td)}</td>
                  </tr>
                ) : (
                  <tr key={s.season}>
                    <td>{s.season}</td><td className="c">{whole(s.gp)}</td>
                    {rb && <><td className="c">{whole(s.car)}</td><td className="c">{whole(s.ruy)}</td></>}
                    <td className="c">{whole(s.rec)}</td><td className="c">{whole(s.ry)}</td><td className="c">{whole(s.td)}</td>
                    <td className="c">{share(s.tsh)}</td><td className="c"><b>{share(rb ? s.scrsh : s.ysh)}</b></td><td className="c">{dec(s.yptpa)}</td>
                    {!rb && <td className="c">{share(s.lead)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h4>Closest past later-round picks</h4>
          {x.like.map((id) => data.byId[id]).filter(Boolean).map((y) => (
            <div className="list-row" key={y.id}>
              <span style={{ flex: 1 }}><b>{y.name}</b> <span className="muted small">{y.school} · {y.year}, pick {y.pick}</span></span>
              <span className={`small ${y.hit ? "up" : "muted"}`}>{result(y, data.lastGraded)}</span>
            </div>
          ))}
          <p className="muted small">By college traits only, hits and misses alike.</p>
        </div>
      </div>
      {x.note && <p className="small"><b>Background:</b> {x.note}.</p>}
      {notes.length > 0 && <p className="small" style={{ color: "var(--pk)" }}>Check first: {notes.join(" · ")}.</p>}
      {canOpen(x.id) && <button className="btn" onClick={() => onOpen(x.id)}>Open report card</button>}
    </div>
  );
}

export default function AlphaFinder({ pos, canOpen, onOpen }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  const [year, setYear] = useState(null);
  const [only, setOnly] = useState(false);
  const [firsts, setFirsts] = useState(false);
  const [sort, setSort] = useState("score");
  const [openId, setOpenId] = useState(null);
  useEffect(() => {
    loadAlpha().then((d) => { setData(d); setYear(d.thisClass); }).catch(() => setError(true));
  }, []);
  const years = useMemo(() => (data ? [...new Set(data.players.map((x) => x.year))].sort((a, b) => b - a) : []), [data]);

  if (error) return <div className="card empty">Couldn&apos;t load the Alpha Finder data files.</div>;
  if (!data) return <div className="skeleton" style={{ height: 420 }} />;

  const coming = year === data.thisClass;
  const list = data.players
    .filter((x) => x.pos === pos && x.year === year && (firsts || x.pick > LATE) && (!only || isAlpha(x)))
    .sort((a, b) => b[sort] - a[sort] || b.chance - a.chance);
  return (
    <>
      <div className="px-title">
        <h1><span>{pos}</span> Alpha Finder</h1>
        <p>Later-round players whose college careers look like past NFL stars&apos;. The trait score ignores draft position. A score of {ALPHA_LINE} or more, the top third of past later-round picks, earns the Alpha tag.</p>
      </div>
      <Record data={data} pos={pos} />
      <div className="px-sheet-bar">
        <select className="select" value={year} onChange={(e) => { setYear(Number(e.target.value)); setOpenId(null); }} aria-label="Draft class">
          {years.map((y) => <option key={y} value={y}>{y} class</option>)}
        </select>
        <button className={`px-pill${only ? " hot" : ""}`} aria-pressed={only} onClick={() => setOnly(!only)}>Alpha tag only</button>
        <button className={`px-pill${firsts ? " hot" : ""}`} aria-pressed={firsts} onClick={() => setFirsts(!firsts)}>Include 1st-rounders</button>
        <button className={`px-pill${sort === "chance" ? " hot" : ""}`} aria-pressed={sort === "chance"} onClick={() => setSort(sort === "chance" ? "score" : "chance")}>Sort by chance to hit</button>
      </div>
      <div className="card">
        <div className="table-wrap">
          <table className="t">
            <thead>
              <tr>
                <th>Player</th>
                <th className="c">{coming ? "Projected pick" : "Pick"}</th>
                <th className="c">Trait score</th>
                <th className="c" title={`Chance of a ${HIT_LABEL[pos]} in his first 3 NFL years, from draft position and traits`}>Chance to hit</th>
                <th className="c" title="What a player picked there usually does">Typical for pick</th>
                <th>{coming ? "Best traits" : "NFL so far"}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((x) => {
                const open = openId === x.id;
                const best = x.traits.filter((t) => t.p >= 75).sort((a, b) => b.p - a.p).slice(0, 3);
                return (
                  <Fragment key={x.id}>
                    <tr>
                      <td>
                        <button className="plink" aria-expanded={open} onClick={() => setOpenId(open ? null : x.id)}>
                          <b>{open ? "▾" : "▸"} {x.name}</b>
                        </button>
                        {isAlpha(x) && <span className="chip accent" style={{ marginLeft: 6 }}>Alpha</span>}
                        <span className="muted small" style={{ display: "block" }}>{x.school}{x.stars ? ` · ${x.stars}-star recruit` : ""}</span>
                      </td>
                      <td className="c">{x.unranked ? "Undrafted" : x.pick}</td>
                      <td className="c"><b style={{ color: tone(x.score) }}>{x.score}</b></td>
                      <td className="c"><b>{Math.round(x.chance)}%</b></td>
                      <td className="c muted">{Math.round(x.typical)}%</td>
                      <td className="small">
                        {coming ? best.map((t) => `${t.label} ${t.fmt(t.value)}`).join(" · ") || <span className="muted">None in the top quarter</span> : <span className={x.hit ? "up" : "muted"}>{result(x, data.lastGraded)}</span>}
                      </td>
                    </tr>
                    {open && <tr><td colSpan={6}><Detail x={x} data={data} canOpen={canOpen} onOpen={onOpen} /></td></tr>}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {!list.length && <div className="empty">No {pos}s match these filters.</div>}
      </div>
      <p className="muted small">
        A hit is a {HIT_LABEL[pos]} by PPR total or points per game (6+ games) in his first three NFL years. Players not projected to be drafted are priced as a last-round pick. College box scores, targets and recruiting from sportsdataverse (ESPN data); NFL results from nflverse (CC BY 4.0).
      </p>
    </>
  );
}
