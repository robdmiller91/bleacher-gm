"use client";

import { useEffect, useState } from "react";
import { parseCsv } from "@/lib/model";
import { dnKey, dnProfileUrl, dnSlug } from "@/lib/dynastyNerds";
import { PROSPECT_CLASS } from "@/lib/prospects";

// The Dynasty Nerds id list, loaded once per page.
let idsPromise = null;
const loadIds = () =>
  (idsPromise ||= fetch("/data/dynastynerds_ids.csv")
    .then((r) => (r.ok ? r.text() : ""))
    .then((t) => Object.fromEntries(parseCsv(t).map((r) => [dnKey(r.Player), r["DN Slug"]])))
    .catch(() => ({})));

const SHOW = 2;
const shortDate = (d) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "");

// Writers' takes from the player's Dynasty Nerds profile: each mock pick or big-board rank with
// its note, newest first, credited and linked back to Dynasty Nerds.
export default function DnTakes({ x }) {
  const [state, setState] = useState({ loading: true, takes: [], url: null });
  const [all, setAll] = useState(false);
  const name = x?.name;
  const current = x?.draftYear === PROSPECT_CLASS;

  useEffect(() => {
    if (!name || !current) return;
    let live = true;
    setState({ loading: true, takes: [], url: null });
    setAll(false);
    loadIds()
      .then((ids) => {
        const slug = dnSlug(name, ids);
        return fetch(`/api/dn-takes?slug=${encodeURIComponent(slug)}`).then((r) => r.json()).then((d) => ({ ...d, url: d.url || dnProfileUrl(slug) }));
      })
      .then((d) => live && setState({ loading: false, takes: d.takes || [], url: d.url, found: d.found }))
      .catch(() => live && setState({ loading: false, takes: [], url: null }));
    return () => {
      live = false;
    };
  }, [name, current]);

  if (!current) return null;
  const { loading, takes, url } = state;
  if (!loading && !takes.length) return null;
  const shown = all ? takes : takes.slice(0, SHOW);

  return (
    <div className="card dn-card">
      <div className="px-panel-head">
        <h3>Dynasty Nerds Takes</h3>
        {url && <a href={url} target="_blank" rel="noopener noreferrer">Profile on Dynasty Nerds ↗</a>}
      </div>
      {loading ? (
        <p className="muted small dn-pad">Loading Dynasty Nerds write-ups…</p>
      ) : (
        <div className="dn-takes">
          {shown.map((t, i) => (
            <div className="dn-take" key={`${t.date}-${t.spot}-${i}`}>
              <div className="dn-take-head">
                <span className="dn-spot">{t.spot}</span>
                <div>
                  {t.boardUrl ? <a href={t.boardUrl} target="_blank" rel="noopener noreferrer">{t.board}</a> : <b>{t.board}</b>}
                  <small>{t.kind === "board" ? "Ranked" : "Picked"} by {t.writer}{t.date ? ` · ${shortDate(t.date)}` : ""}</small>
                </div>
              </div>
              {t.paragraphs.map((p, j) => <p key={j}>{p}</p>)}
            </div>
          ))}
          {takes.length > SHOW && (
            <button className="dn-more" onClick={() => setAll(!all)}>
              {all ? "Show fewer" : `Show all ${takes.length} takes`}
            </button>
          )}
          <p className="muted small dn-credit">Write-ups by Dynasty Nerds writers, from dynastynerds.com.</p>
        </div>
      )}
    </div>
  );
}
