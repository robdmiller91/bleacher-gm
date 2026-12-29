#!/usr/bin/env python3
"""Alpha Finder: which later-round QBs, RBs, WRs and TEs have the college profile of past NFL stars?

Writes public/data/alpha_players.csv and alpha_seasons.csv for the Prospects page (Alpha Finder tab).

  python3 -m venv /tmp/alpha && /tmp/alpha/bin/pip install numpy pandas pyarrow scikit-learn statsmodels
  /tmp/alpha/bin/python scripts/alpha_finder.py --class 2027 --cache /tmp/alpha/raw

For a new draft class: add prospects_<year>.csv, its seasons in prospect_seasons.csv, the projected picks
in draft_consensus_<year>.csv and last year's draft in prospect_history.csv, then run with --class <year>.
Keep the cache outside this folder; it's about 150 MB.

Sources: sportsdataverse-data (ESPN college box scores, targets, recruits) and nflverse (CC BY 4.0).

Method. Per-season rates use only the games a player appeared in. Each trait is a z-score against players
drafted after pick 32; the trait score is their plain average (no fitted weights). A logistic model on
log(pick) + trait score gives the chance of a hit in his first three NFL seasons: a top-24 season for RB
and WR, top-12 for QB and TE, by PPR total or points per game (6+ games). A past class is scored by a model that
never saw that class; first-rounders are priced by a fit that includes past first-rounders, blended into
the later-round fit over picks 24-40. The trait list was chosen on 2018-2024 drafts, then checked on 2009-2017 drafts.
Quarterbacks: only 9 of 121 later-round picks hit in 2009-2024, too few to choose traits from. Their traits are
the five that best separated hits from misses among FIRST-round QBs, then checked on the later rounds.
"""
import argparse, os, re, unicodedata, urllib.request, warnings
from concurrent.futures import ThreadPoolExecutor
import numpy as np, pandas as pd, statsmodels.api as sm

warnings.filterwarnings("ignore")
ap = argparse.ArgumentParser()
ap.add_argument("--class", dest="cls", type=int, default=2027)
ap.add_argument("--cache", required=True)
ap.add_argument("--out", default=None)
args = ap.parse_args()
CLASS, RAW = args.cls, args.cache
DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "data")
OUT = args.out or DATA
FIRST_COLLEGE, FIRST_DRAFT, SITE_DRAFT = 2004, 2009, 2018  # site files cover drafts from 2018
BLEND = (24, 40)  # picks over which the first-round fit hands over to the later-round fit (see score)
COLLEGE = range(FIRST_COLLEGE, CLASS)

# Higher is better except NEG. boyr = college year of the first breakout season, ouths = years out of high school.
TRAITS = {
    "QB": ["c_qbr", "c_tds", "c_tdp", "c_rypg", "b_rypg"],
    "WR": ["c_tsh", "c_ysh", "boyr", "nbo", "c_yptpa_hard", "b_yptpa", "ouths", "rgrade"],
    "RB": ["b_yptpa", "c_recpg", "early_s", "boyr", "c_scrsh", "b_scrsh_hard", "c_ypc", "wt", "ouths", "rgrade"],
    "TE": ["early", "boyr", "c_recpg", "c_tsh", "b_yptpa", "ouths", "rgrade", "comp"],
}
NEG = {"boyr", "ouths"}
HIT = {"QB": "n12", "WR": "n24", "RB": "n24", "TE": "n12"}
BREAKOUT = {"WR": 0.20, "RB": 0.20, "TE": 0.15}  # share of team receiving yards (RB: scrimmage yards)
ALIAS = {
    "ryanwilliams": "ryancolemanwilliams", "hollywoodbrown": "marquisebrown", "bisijohnson": "olabisijohnson",
    "deeeskridge": "dwayneeskridge", "joshuapalmer": "joshpalmer", "kennygainwell": "kennethgainwell", "nathanieldell": "tankdell",
}


def nk(s):
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode().lower()
    s = re.sub("[^a-z]", "", re.sub(r"\b(jr|sr|ii|iii|iv|v)\b\.?", "", s))
    return ALIAS.get(s, s)


slug = lambda n: re.sub(r"^-|-$", "", re.sub("[^a-z0-9]+", "-", n.lower()))
num = lambda s: pd.to_numeric(s, errors="coerce")
raw = lambda f: pd.read_parquet(os.path.join(RAW, f + ".parquet"))


def download():
    os.makedirs(RAW, exist_ok=True)
    s = "https://github.com/sportsdataverse/sportsdataverse-data/releases/download/"
    n = "https://github.com/nflverse/nflverse-data/releases/download/"
    urls = [f"{s}{p}_{y}.parquet" for y in COLLEGE for p in ("espn_cfb_player_box/player_box", "espn_cfb_adv_receiving/adv_receiving", "espn_cfb_team_box/team_box")]
    urls += [f"{s}cfb_recruits/cfb_recruits_{y}.parquet" for y in range(2002, CLASS)]
    urls += [f"{n}stats_player/stats_player_reg_{y}.parquet" for y in range(FIRST_DRAFT, CLASS)]
    urls += [f"{n}draft_picks/draft_picks.parquet", f"{n}players/players.parquet"]

    def get(u):
        p = os.path.join(RAW, u.rsplit("/", 1)[1])
        if not os.path.exists(p):  # delete the cache to refresh the current season
            urllib.request.urlretrieve(u, p + ".part")
            os.rename(p + ".part", p)

    with ThreadPoolExecutor(8) as ex:
        list(ex.map(get, urls))


def load_games():
    """One row per player per game, with his team's totals, his targets and the opponent's pass defence rank."""
    out = []
    stats = {"rec": "receptions", "ry": "receivingYards", "rtd": "receivingTouchdowns", "car": "rushingAttempts", "ruy": "rushingYards", "rutd": "rushingTouchdowns", "pr": "puntReturns", "kr": "kickReturns", "py": "passingYards", "ptd": "passingTouchdowns", "pint": "interceptions"}
    key = ["game_id", "team_id"]
    for y in COLLEGE:
        b = raw(f"player_box_{y}")
        for k, c in stats.items():
            b[k] = num(b[c]).fillna(0) if c in b else 0.0
        m = b["completions/passingAttempts"].astype(str).str.extract(r"^(\d+)/(\d+)$")
        b["cmp"], b["patt"] = num(m[0]).fillna(0), num(m[1]).fillna(0)
        b.loc[b.patt == 0, ["py", "ptd", "pint"]] = 0  # defenders' interceptions share that column
        b["qbr"] = num(b.adjQBR)
        b[key + ["athlete_id"]] = b[key + ["athlete_id"]].astype(str)
        g = b.groupby(key + ["athlete_id"]).agg(name=("athlete_name", "first"), qbr=("qbr", "max"), **{k: (k, "sum") for k in [*stats, "cmp", "patt"]}).reset_index()
        t = g.groupby(key).agg(T_ry=("ry", "sum"), T_rtd=("rtd", "sum"), T_patt=("patt", "sum"), T_ruy=("ruy", "sum"), T_maxry=("ry", "max")).reset_index()
        g = g.merge(t, on=key)
        opp = t[key].merge(t[key], on="game_id", suffixes=("", "_o"))
        opp = opp[opp.team_id != opp.team_id_o]
        g = g.merge(opp, on=key, how="left")
        d = t.merge(opp, on=key).groupby("team_id_o").agg(a=("T_ry", "sum"), b=("T_patt", "sum"), n=("game_id", "count"))
        d = d[d.n >= 6]
        d["dypa"] = (d.a / d.b).rank(pct=True)  # low = good pass defence
        g = g.merge(d[["dypa"]].reset_index(), on="team_id_o", how="left")
        a = raw(f"adv_receiving_{y}")
        a["game_id"] = a.game_id.astype(str)
        a["team_id"] = a.pos_team_id.astype(str).str.replace(".0", "", regex=False)
        a["k"] = a.receiver_player_name.map(nk)
        a["Tar"] = num(a.Tar).fillna(0)
        a = a.groupby(key + ["k"]).agg(tar=("Tar", "sum")).reset_index()
        a["T_tar"] = a.groupby(key).tar.transform("sum")
        g["k"] = g.name.map(nk)
        g = g.merge(a, on=key + ["k"], how="left")
        g["season"] = y
        out.append(g)
    return pd.concat(out, ignore_index=True)


def site_players(G):
    """Drafts from 2018 and the coming class: our own files, matched to box scores by name, season and yards."""
    h, c = pd.read_csv(f"{DATA}/prospect_history.csv"), pd.read_csv(f"{DATA}/prospects_{CLASS}.csv")
    hs, cs = pd.read_csv(f"{DATA}/prospect_history_seasons.csv"), pd.read_csv(f"{DATA}/prospect_seasons.csv")
    c["Player Id"], cs["Player Id"], c["Draft Year"] = c.Player.map(slug), cs.Player.map(slug), CLASS
    bio = pd.concat([h, c], ignore_index=True)
    bio = bio[bio.Position.isin(TRAITS)].set_index("Player Id")
    ss = pd.concat([hs, cs], ignore_index=True).rename(columns={"Player Id": "pid", "Season": "season"})
    ss = ss[ss.pid.isin(bio.index)].reset_index(drop=True)
    A = G.groupby(["season", "k", "athlete_id", "team_id"]).agg(ry=("ry", "sum"), ruy=("ruy", "sum"), patt=("patt", "sum")).reset_index()
    A = A[A.ry.abs() + A.ruy.abs() + A.patt > 0]
    idx, aid, tid = A.groupby(["season", "k"]).indices, [], []
    for p, y, ry, ru in zip(ss.Player, ss.season, ss["Rec Yds"], ss["Rush Yds"]):
        i = idx.get((y, nk(p)))
        m = None
        if i is not None:
            q = A.iloc[i]
            e = (q.ry - ry).abs() + (q.ruy - ru).abs()
            if e.min() <= max(60, 0.2 * (ry + ru)):
                m = q.loc[e.idxmin()]
        aid.append(m.athlete_id if m is not None else None)
        tid.append(m.team_id if m is not None else None)
    ss["athlete_id"], ss["team_id"] = aid, tid
    return bio, ss


def older_players(G):
    """2009-2017 drafts from nflverse, matched by name and college."""
    dp, pl = raw("draft_picks"), raw("players").set_index("gsis_id")
    dp = dp[dp.season.between(FIRST_DRAFT, SITE_DRAFT - 1) & dp.position.isin(TRAITS) & dp.gsis_id.notna()]
    tn = pd.concat([raw(f"team_box_{y}")[["team_id", "team_name"]] for y in range(FIRST_COLLEGE, SITE_DRAFT - 1)])
    tn["team_id"] = tn.team_id.astype(str)
    tn = tn.drop_duplicates("team_id").set_index("team_id").team_name
    ck = lambda s: re.sub("[^a-z]", "", str(s).lower().replace("st.", "state"))
    A = G[G.season < SITE_DRAFT - 1].groupby(["season", "k", "athlete_id", "team_id"]).agg(ry=("ry", "sum"), ruy=("ruy", "sum"), py=("py", "sum")).reset_index()
    A["tot"], A["qtot"] = A.ry + A.ruy, A.ry + A.ruy + A.py
    byk, bio, rows = A.groupby("k").indices, [], []
    for r in dp.itertuples():
        p = pl.loc[r.gsis_id] if r.gsis_id in pl.index else {}
        names = {nk(r.pfr_player_name), nk(p.get("display_name") or r.pfr_player_name), nk(f"{p.get('football_name') or ''} {p.get('last_name') or ''}")}
        i = np.concatenate([byk[k] for k in names if k in byk] or [np.array([], int)])
        c = A.iloc[np.sort(i)]
        c = c[c.season.between(r.season - 5, r.season - 1)]
        if not len(c):
            continue
        q = c.groupby("athlete_id").agg(tot=("qtot" if r.position == "QB" else "tot", "sum"), last=("season", "max"), team=("team_id", "last")).reset_index()
        co = ck(r.college)
        m = q.team.map(tn).fillna("").map(lambda t: bool(co) and ck(t).startswith(co))
        z = q[m] if m.any() else q[q["last"] >= r.season - 2]
        if not m.any() and len(z) != 1:
            continue
        aid = z.sort_values("tot").iloc[-1].athlete_id
        s = A[(A.athlete_id == aid) & (A.season < r.season) & (A.season >= r.season - 6)].drop_duplicates("season")
        rows += [dict(pid=r.gsis_id, season=q.season, athlete_id=q.athlete_id, team_id=q.team_id) for q in s.itertuples()]
        bio.append({"Player Id": r.gsis_id, "Player": r.pfr_player_name, "Position": r.position, "School": r.college, "Draft Year": r.season, "Round": r.round, "Pick": r.pick, "Weight": p.get("weight")})
    return pd.DataFrame(bio).set_index("Player Id"), pd.DataFrame(rows)


def season_traits(G, ss):
    g = G.merge(ss[["pid", "season", "athlete_id", "team_id"]].dropna(), on=["season", "athlete_id", "team_id"])
    g = g[(g.rec + g.car + g.pr + g.kr + g.tar.fillna(0) + g.patt) > 0].copy()
    g["scr"], g["T_scr"] = g.ry + g.ruy, g.T_ry + g.T_ruy
    g["lead"] = ((g.ry >= g.T_maxry) & (g.ry > 0)).astype(float)
    out = []
    for (pid, y), x in g.groupby(["pid", "season"]):
        n, s = len(x), x[["ry", "rec", "rtd", "car", "ruy", "rutd", "scr", "T_ry", "T_patt", "T_scr"]].sum()
        t, h = x[x.T_tar >= 10], x[x.dypa <= 0.5]
        st = x[x.patt >= 10]  # a quarterback's rates use games with 10+ passes
        v = st[st.qbr.notna()]
        qb = x[["cmp", "patt", "py", "ptd", "pint"]].sum()
        out.append(dict(
            cmp=qb.cmp, att=qb.patt, py=qb.py, ptd=qb.ptd, pint=qb.pint, starts=len(st), st_ruy=st.ruy.sum(),
            qbr=np.average(v.qbr, weights=v.patt) if len(v) else np.nan,
            pid=pid, season=y, gp=n, rec=s.rec, ry=s.ry, td=s.rtd + s.rutd, car=s.car, ruy=s.ruy,
            yptpa=s.ry / max(s.T_patt, 1), ysh=s.ry / max(s.T_ry, 1), scrsh=s.scr / max(s.T_scr, 1), recpg=s.rec / n, lead=x.lead.mean(),
            ypc=s.ruy / s.car if s.car >= 40 else np.nan, tsh=t.tar.sum() / t.T_tar.sum() if len(t) >= 3 else np.nan,
            yptpa_hard=h.ry.sum() / h.T_patt.sum() if len(h) >= 3 and h.T_patt.sum() > 0 else np.nan,
            scrsh_hard=h.scr.sum() / h.T_scr.sum() if len(h) >= 3 else np.nan))
    P = pd.DataFrame(out)
    if "Rec Yds" not in ss:
        return P.assign(est=0)
    # Seasons with no game-level match (mostly FCS): season totals over all team games, 7.4 yards per attempt.
    P = ss.drop(columns=["athlete_id", "team_id"]).merge(P, on=["pid", "season"], how="left")
    f = P.gp.isna()
    q, games, cr = P[f], P["Team Games"].replace(0, np.nan), P["Rush Att"]
    fill = dict(
        cmp=P["Pass Cmp"], att=P["Pass Att"], py=P["Pass Yds"], ptd=P["Pass TD"], pint=P["Pass Int"], starts=games, st_ruy=P["Rush Yds"],
        gp=games, rec=P.Rec, ry=P["Rec Yds"], td=P["Rec TD"] + P["Rush TD"], car=cr, ruy=P["Rush Yds"],
        yptpa=P["Rec Yds"] / (P["Team Rec Yds"] / 7.4), ysh=P["Rec Yds"] / P["Team Rec Yds"], recpg=P.Rec / games,
        scrsh=(P["Rec Yds"] + P["Rush Yds"]) / (P["Team Rec Yds"] + P["Team Rush Yds"]), ypc=(P["Rush Yds"] / cr).where(cr >= 40))
    for k, v in fill.items():
        P.loc[f, k] = v[f]
    return P.assign(est=f.astype(int))


def recruits():
    R = pd.concat([raw(f"cfb_recruits_{y}") for y in range(2002, CLASS)])
    R["k"], R["stars"], R["grade"] = R.player_name.map(nk), num(R.stars), num(R.grade)
    R["skill"] = R.position.isin(["WR", "RB", "TE", "ATH", "APB", "QB", "DUAL", "PRO"])
    return R


def career(bio, P, R, nfl):
    byk, rows = R.groupby("k").indices, {}
    for pid, x in P.groupby("pid"):
        if pid not in bio.index:
            continue
        b, x, d = bio.loc[pid], x.sort_values("season"), {}
        pos, first = b.Position, x.season.min()
        r = R.iloc[byk.get(nk(b.Player), [])]
        r = r[r.season.between(first - 3, first)]
        r = r[r.skill] if r.skill.any() else r
        hs, d["stars"], d["rgrade"] = r.sort_values("season", kind="stable").iloc[-1][["season", "stars", "grade"]] if len(r) else (np.nan,) * 3
        yr = x.season - (first if pd.isna(hs) else hs) + 1
        q = x[x.gp >= 5] if (x.gp >= 5).any() else x
        for c in ("yptpa", "scrsh_hard"):
            d["b_" + c] = q[c].max()
        w = x.gp.clip(lower=0.1)
        for c in ("ysh", "tsh", "scrsh", "recpg", "ypc", "yptpa_hard"):
            m = x[c].notna()
            d["c_" + c] = np.average(x[c][m], weights=w[m]) if m.any() else np.nan
        if pos == "QB":
            n, full, v = max(x.starts.sum(), 1), x[x.att >= 100], x[x.qbr.notna() & (x.att > 0)]
            d["c_qbr"] = np.average(v.qbr, weights=v.att) if len(v) else np.nan
            d["c_tds"], d["c_tdp"], d["c_rypg"] = x.td.sum() / n + x.ptd.sum() / n, x.ptd.sum() / max(x.att.sum(), 1), x.st_ruy.sum() / n
            d["b_rypg"] = (full.ruy / full.starts).max() if len(full) else np.nan
        e = q[yr[q.index] <= 2]
        d["early"], d["early_s"] = (e.ysh.max(), e.scrsh.max()) if len(e) else (0, 0)
        k = q[(q.scrsh if pos == "RB" else q.ysh) >= BREAKOUT.get(pos, 9)]
        d["boyr"], d["nbo"], d["comp"] = (yr[k.index].min() if len(k) else 6), len(k), x.gp.sum()
        d["ouths"], d["wt"], d["est"] = b["Draft Year"] - hs, num(b.Weight), x.est.mean()
        n = nfl.get(pid)
        if n is not None:
            n = n[(n.pos == "QB") == (pos == "QB")]  # a QB who became a tight end doesn't count as a QB hit
        if n is not None and len(n):
            a = n[n.season < b["Draft Year"] + 3]
            top = lambda z, c: int((z[["rk", "prk"]].min(axis=1) <= c).sum())
            d.update(n12=top(a, 12), n24=top(a, 24), all12=top(n, 12), all24=top(n, 24), best=n[["rk", "prk"]].min(axis=1).min())
        rows[pid] = d
    return bio.join(pd.DataFrame(rows).T, how="inner")


def nfl_finishes():
    out = []
    for y in range(FIRST_DRAFT, CLASS):
        d = raw(f"stats_player_reg_{y}")
        d = d[d.player_id.notna() & (d.games <= 18) & d.position.isin(["QB", "WR", "RB", "TE", "FB"])].copy()
        d["pos"] = d.position.replace({"FB": "RB"})
        d["ppg"] = d.fantasy_points_ppr / d.games
        d["rk"] = d.groupby("pos").fantasy_points_ppr.rank(ascending=False, method="min")
        d["prk"] = d[d.games >= 6].groupby("pos").ppg.rank(ascending=False, method="min")
        out.append(d[["player_id", "season", "pos", "rk", "prk"]])
    return dict(list(pd.concat(out).groupby("player_id")))


def zscores(tr, te, fs):
    X = tr[fs].astype(float)
    lo, hi, med = X.quantile(0.02), X.quantile(0.98), X.median()
    f = lambda D: D[fs].astype(float).fillna(med).clip(lo, hi, axis=1)
    sign = np.array([-1 if k in NEG else 1 for k in fs])
    m, s = f(tr).mean(), f(tr).std() + 1e-9
    return (f(tr) - m) / s * sign, (f(te) - m) / s * sign


def score(Z):
    out = []
    for pos, fs in TRAITS.items():
        D = Z[Z.Position == pos]
        done = D[D["Draft Year"] <= CLASS - 3].copy()
        done["hit"] = (done[HIT[pos]].astype(float) > 0).astype(int)
        base = done[done.Pick > 32]
        for y in sorted(D["Draft Year"].unique()):
            tr, te = base[base["Draft Year"] != y].copy(), D[D["Draft Year"] == y].copy()
            a, b = zscores(tr, te, fs)
            ca, cb = a.mean(axis=1), b.mean(axis=1)
            tr["t"], te["t"] = (ca - ca.mean()) / ca.std(), (cb - ca.mean()) / ca.std()
            X = lambda d: np.column_stack([np.ones(len(d)), np.log(d.Pick.astype(float)), d.t])
            te["chance"] = sm.Logit(tr.hit, X(tr)).fit(disp=0).predict(X(te))
            te["typical"] = sm.Logit(tr.hit, X(tr)[:, :2]).fit(disp=0).predict(X(te)[:, :2])
            # Later picks say little about round 1 (they'd price a top QB near 90%), so first-rounders
            # get their chances from a fit that includes past first-rounders. Around the turn the two fits
            # are blended (all first-round fit at BLEND[0] and before, all later fit from BLEND[1]), so a
            # player whose projection crosses pick 32 doesn't jump by 15 points.
            w = ((BLEND[1] - te.Pick.astype(float)) / (BLEND[1] - BLEND[0])).clip(0, 1)
            top = w > 0
            if top.any():
                al = done[done["Draft Year"] != y].copy()
                al["t"] = (zscores(tr, al, fs)[1].mean(axis=1) - ca.mean()) / ca.std()
                for k, cols in (("chance", None), ("typical", 2)):
                    early = sm.Logit(al.hit, X(al)[:, :cols]).fit(disp=0).predict(X(te[top])[:, :cols])
                    te.loc[top, k] = w[top] * early + (1 - w[top]) * te.loc[top, k]
            te["score"] = [(tr.t < v).mean() * 100 for v in te.t]
            for k in fs:
                v, c = te[k].astype(float), tr[k].astype(float).dropna()
                p = v.map(lambda q: np.nan if pd.isna(q) else 100 * ((c < q).mean() + (c == q).mean() / 2))
                te["p_" + k] = 100 - p if k in NEG else p
            # The three most similar later-round picks from other classes, hits and misses alike.
            dist = lambda i: ((a - b.loc[i]) ** 2).sum(axis=1)
            te["like"] = ["|".join(dist(i).nsmallest(3).index) for i in te.index]
            out.append(te)
    return pd.concat(out)


def main():
    download()
    G, R, nfl = load_games(), recruits(), nfl_finishes()
    bio1, ss1 = site_players(G)
    bio0, ss0 = older_players(G)
    P1, P0 = season_traits(G, ss1), season_traits(G, ss0)
    P1["pid"], bio = P1.pid.astype(str), pd.concat([career(bio0, P0, R, nfl), career(bio1, P1, R, nfl)])
    con = pd.read_csv(f"{DATA}/draft_consensus_{CLASS}.csv")
    proj = dict(zip(con.Player.map(slug), con["Projected Pick"]))
    new = bio["Draft Year"] == CLASS
    bio.loc[new, "Pick"] = [proj.get(i, np.nan) for i in bio.index[new]]
    bio["unranked"] = bio.Pick.isna().astype(int)
    bio["Pick"] = num(bio.Pick).fillna(260).clip(upper=262)  # no projection: priced as a last-round pick
    Z = score(bio)
    Z.to_pickle(os.path.join(RAW, "scored.pkl"))

    flat = [k for k in dict.fromkeys(sum(TRAITS.values(), []))]
    T = pd.DataFrame({"Id": Z.index, "Player": Z.Player.values, "Position": Z.Position.values, "School": Z.School.values, "Class": Z["Draft Year"].astype(int).values,
                      "Pick": Z.Pick.astype(int).values, "Unranked": Z.unranked.values, "Score": Z.score.round().astype(int).values,
                      "Chance": (Z.chance * 100).round(1).values, "Typical": (Z.typical * 100).round(1).values, "Stars": Z.stars.values, "Games": Z.comp.astype(int).values,
                      "Estimated": (Z.est.astype(float) > 0).astype(int).values, "Top12 3yr": Z.n12.values, "Top24 3yr": Z.n24.values, "Top12 All": Z.all12.values, "Top24 All": Z.all24.values,
                      "Best": Z.best.values, "Like": Z.like.values})
    for k in flat:
        T[k] = Z[k].astype(float).round(3).values
        T["p_" + k] = Z["p_" + k].astype(float).round().values
    ints = ["Stars", "Top12 3yr", "Top24 3yr", "Top12 All", "Top24 All", "Best"] + ["p_" + k for k in flat]
    T[ints] = T[ints].apply(num).astype("Int64")
    T.to_csv(f"{OUT}/alpha_players.csv", index=False)
    P = pd.concat([P0, P1])
    P = P[P.pid.isin(Z.index)].sort_values(["pid", "season"])
    S = P[["pid", "season", "gp", "rec", "ry", "car", "ruy", "td", "est", "cmp", "att", "py", "ptd", "pint"]].copy()
    S[S.columns[2:]] = S[S.columns[2:]].round().astype("Int64")
    pas = P.pid.map(Z.Position) == "QB"
    S.loc[~pas, ["cmp", "att", "py", "ptd", "pint"]] = pd.NA
    S["qbr"] = P.qbr.where(pas).astype(float).round(1)
    for k in ("tsh", "ysh", "scrsh", "yptpa", "yptpa_hard", "lead"):
        S[k] = P[k].astype(float).round(3)
    S.to_csv(f"{OUT}/alpha_seasons.csv", index=False)

    L = Z[(Z.Pick > 32) & (Z["Draft Year"] <= CLASS - 3)].copy()
    L["hit"] = [float(L[HIT[p]].iloc[i]) > 0 for i, p in enumerate(L.Position)]
    L["flag"] = L.score >= 200 / 3
    print(len(T), "players,", len(S), "seasons")
    print(L.groupby(["Position", "flag"]).hit.agg(["sum", "count"]))


main()
