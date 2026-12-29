"""Rebuild the NFL draft projection from the mock drafts in mock_picks_<year>.csv.

mock_picks_<year>.csv holds every QB/RB/WR/TE pick from the tracked NFL mock drafts, one row per pick:
Source, Date, Through (the last pick the mock covers), Pick, Team, Abbr, Via, Player, Position, School,
the landing-room columns (Room Leader, Leader Share, Volume Rank) and URL.

This script:
  1. Recomputes the `Mocks` column of draft_consensus_<year>.csv for skill players: his average pick
     across the mocks. A mock that leaves him out counts as 8 picks past its last pick, or his big-board
     median if that is later (so a round-1 mock doesn't drag a day-3 player up). Blank if no mock has him.
     Defenders and linemen keep their old Mocks value, since only skill picks are tracked.
  2. Recomputes `Median` (of STM, Tankathon, DraftTek, PFN and Mocks), `Sources` and `Projected Pick`
     (in median order, the next open pick at or after the rounded median).
  3. With --snapshot, first copies the old Projected Pick to `Prior Pick`. The mock draft uses the move
     from Prior Pick to Projected Pick to nudge rookie-board spots (see lib/mockDraft.js), so snapshot
     once per refresh, at the refresh after the rookie boards were last read.
  4. With --stats <nflverse stats_player_reg_<season>.parquet>, fills the landing-room columns: the team's
     leader at the position and his share of the team's pass attempts (QB), carries (RB) or targets
     (WR/TE), and the team's rank of 32 in pass attempts (QB/WR/TE) or carries (RB).

Usage: python scripts/nfl_mocks.py --class 2027 [--snapshot] [--stats path/to/stats_player_reg_2026.parquet]
Then rerun scripts/alpha_finder.py --class 2027, which prices the class by Projected Pick.
"""
import argparse, csv, math, os, re, statistics, unicodedata

ap = argparse.ArgumentParser()
ap.add_argument("--class", dest="cls", type=int, default=2027)
ap.add_argument("--snapshot", action="store_true")
ap.add_argument("--stats")
args = ap.parse_args()
DATA = os.path.join(os.path.dirname(__file__), "..", "public", "data")
BOARDS = ["STM", "Tankathon", "DraftTek", "PFN"]
SKILL = {"QB", "RB", "WR", "TE"}


def slug(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def fmt(v):
    return "" if v is None else (str(int(v)) if float(v).is_integer() else f"{v:.1f}")


def read(path):
    with open(path, newline="") as f:
        r = csv.DictReader(f)
        return r.fieldnames, list(r)


def write(path, fields, rows):
    with open(path, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields, lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


cons_path = f"{DATA}/draft_consensus_{args.cls}.csv"
mock_path = f"{DATA}/mock_picks_{args.cls}.csv"
cfields, cons = read(cons_path)
mfields, picks = read(mock_path)
_, bio = read(f"{DATA}/prospects_{args.cls}.csv")

if args.snapshot:
    if "Prior Pick" not in cfields:
        cfields.insert(cfields.index("Projected Pick"), "Prior Pick")
    for r in cons:
        r["Prior Pick"] = r.get("Projected Pick", "")
elif "Prior Pick" not in cfields:
    cfields.insert(cfields.index("Projected Pick"), "Prior Pick")

# 1. Mocks
mocks = {}
for p in picks:
    m = mocks.setdefault(p["Source"], {"through": int(p["Through"]), "picks": {}})
    m["picks"][slug(p["Player"])] = int(p["Pick"])
skill = {slug(r["Player"]) for r in bio if r["Position"] in SKILL} | {slug(p["Player"]) for p in picks}
known = {slug(r["Player"]) for r in cons}
for p in picks:  # a mocked player the big boards don't list yet
    if slug(p["Player"]) not in known:
        cons.append({k: "" for k in cfields} | {"Player": p["Player"]})
        known.add(slug(p["Player"]))
for r in cons:
    k = slug(r["Player"])
    if k not in skill:
        continue
    if not any(k in m["picks"] for m in mocks.values()):
        r["Mocks"] = ""
        continue
    boards = [v for v in (num(r[b]) for b in BOARDS) if v is not None]
    bmed = statistics.median(boards) if boards else 0
    vals = [m["picks"].get(k, max(m["through"] + 8, bmed)) for m in mocks.values()]
    r["Mocks"] = f"{sum(vals) / len(vals):.1f}"

# 2. Median and Projected Pick
order = []
for i, r in enumerate(cons):
    vals = [v for v in (num(r[b]) for b in BOARDS + ["Mocks"]) if v is not None]
    r["Sources"] = str(len(vals))
    r["Median"] = fmt(statistics.median(vals)) if vals else ""
    if vals:
        order.append((statistics.median(vals), statistics.mean(vals), i))
taken = set()
for r in cons:
    r["Projected Pick"] = ""
for med, _, i in sorted(order):
    p = max(1, math.floor(med + 0.5))
    while p in taken:
        p += 1
    taken.add(p)
    cons[i]["Projected Pick"] = str(p)
write(cons_path, cfields, cons)

# 4. Landing rooms
if args.stats:
    import pandas as pd

    s = pd.read_parquet(args.stats)
    team = "recent_team" if "recent_team" in s else "team"
    name = "player_display_name" if "player_display_name" in s else "player_name"
    vol = {"QB": "attempts", "RB": "carries", "WR": "targets", "TE": "targets"}
    rank_by = {"QB": "attempts", "RB": "carries", "WR": "attempts", "TE": "attempts"}
    tot = s.groupby(team)[["attempts", "carries", "targets"]].sum()
    ranks = {c: tot[c].rank(ascending=False, method="min").astype(int) for c in tot}
    for p in picks:
        pos, ab = p["Position"], p["Abbr"]
        room = s[(s[team] == ab) & (s.position == pos)]
        if room.empty or ab not in tot.index:
            continue
        lead = room.sort_values(vol[pos], ascending=False).iloc[0]
        p["Room Leader"] = lead[name]
        p["Leader Share"] = str(round(100 * lead[vol[pos]] / max(1, tot.loc[ab, vol[pos]])))
        p["Volume Rank"] = str(ranks[rank_by[pos]][ab])
    write(mock_path, mfields, picks)

moved = sorted(((r["Player"], r["Prior Pick"], r["Projected Pick"]) for r in cons if r.get("Prior Pick") and r["Projected Pick"] and r["Player"] and slug(r["Player"]) in skill),
               key=lambda x: int(x[2]))
print(f"{len(cons)} players, {len(mocks)} mocks")
for n, a, b in moved[:45]:
    print(f"  {b:>4} (was {a:>4})  {n}")
