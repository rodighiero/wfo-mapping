"""
scripts/plate_2.py — Plate 2: among its kin.

The plant let go into its relations — information design only, flat black on
white: no palette, no serif type, no engraving, no decorative header/subtitle/
rule/reading-note/provenance prose. What is shown:

  · THE DESCENT — a containment funnel: each rank a centred bar, width ∝
    log(n_leaves); the single largest drop annotated (×N falls away).
  · THE GENUS — the 73 sibling epithets as one field, alba picked out.
  · IT DIVIDES — the two subspecies the "one plant" splits into.

Reads:  data/plants/nymphaea_alba.json   (scripts/plant_record.py, "relations")
Writes: flora-atlas/plates/plate_2.png

Usage (from repo root): python flora-atlas/scripts/plate_2.py
"""

import json
import math
from pathlib import Path

import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle

RECORD_JSON = Path("data/plants/nymphaea_alba.json")
OUT         = Path("flora-atlas/plates/plate_2.png")

DPI = 150
W_PX, H_PX = 3508, 4961
FIGSIZE = (W_PX / DPI, H_PX / DPI)

BLACK = "#000000"
GREY  = "#999999"


def main() -> None:
    data     = json.loads(RECORD_JSON.read_text(encoding="utf-8"))
    rec      = data["record"]
    lineage  = data["lineage"]
    rel      = data["relations"]

    fig = plt.figure(figsize=FIGSIZE, dpi=DPI)
    ax = fig.add_axes([0, 0, 1, 1]); ax.set_xlim(0, 1); ax.set_ylim(0, 1); ax.axis("off")
    T = ax.text

    L, R = 0.06, 0.94
    T(L, 0.958, f"{rec['scientificName']} — one of {rel['total_leaves']:,}",
      fontsize=29, color=BLACK, va="center")

    # ── The descent — containment funnel, width ∝ log(n_leaves) ────────────────
    T(L, 0.905, "THE DESCENT", fontsize=19, color=BLACK, va="center")
    logmax = math.log10(max(lineage[0]["n_leaves"], 1))
    HALF, BH, Y0, STEP, cx = 0.42, 0.014, 0.855, 0.050, 0.5
    prev = None
    for i, node in enumerate(lineage):
        y = Y0 - i * STEP
        n = node["n_leaves"]
        half = HALF * math.log10(max(n, 1)) / logmax
        is_sp = node["rank"] == "species"
        if prev is not None:
            py, ph = prev
            ax.plot([cx - ph, cx - half], [py - BH / 2, y + BH / 2], color=GREY, lw=0.6)
            ax.plot([cx + ph, cx + half], [py - BH / 2, y + BH / 2], color=GREY, lw=0.6)
        ax.add_patch(Rectangle((cx - half, y - BH / 2), 2 * half, BH,
                               facecolor=BLACK if is_sp else GREY, edgecolor="none"))
        T(cx, y + BH / 2 + 0.006,
          f"{node['rank'].upper()}    {node['label']}    {n:,}",
          ha="center", va="bottom", fontsize=17, color=BLACK,
          weight="bold" if is_sp else "normal")
        prev = (y, half)

    drops = [(lineage[j]["n_leaves"] / max(lineage[j + 1]["n_leaves"], 1), j)
             for j in range(len(lineage) - 1)]
    factor, j = max(drops)
    y_gap = (Y0 - j * STEP + Y0 - (j + 1) * STEP) / 2
    T(0.895, y_gap, f"×{factor:,.0f} falls away", ha="right", va="center",
      fontsize=15, color=GREY)

    # ── The genus — 73 epithets as one field, alba picked out ──────────────────
    sibs = sorted(rel["siblings"]["names"] + [rec["scientificName"]])
    prefix = rel["genus"] + " "
    entries = [(s.replace(prefix, "", 1), s == rec["scientificName"]) for s in sibs]

    T(L, 0.455, f"THE GENUS {rel['genus'].upper()} — {len(entries)} SPECIES",
      fontsize=19, color=BLACK, va="center")
    NCOL, top, rowh = 6, 0.420, 0.015
    per = math.ceil(len(entries) / NCOL)
    colw = (R - L) / NCOL
    for idx, (ep, mine) in enumerate(entries):
        c, r_ = divmod(idx, per)
        x, y = L + c * colw, top - r_ * rowh
        T(x, y, ("▸ " if mine else "") + ep, fontsize=15, va="center",
          color=BLACK if mine else GREY, weight="bold" if mine else "normal")

    # ── It divides — the two subspecies ────────────────────────────────────────
    children = rel["children"]
    yb = 0.095
    T(L, yb, f"IT DIVIDES — {len(children)} SUBSPECIES", fontsize=19, color=BLACK,
      va="center")
    x = L + 0.36
    for ch in children:
        short = ch["label"].replace(rec["scientificName"] + " ", "")
        T(x, yb, short, fontsize=18, color=BLACK, va="center")
        x += 0.20

    OUT.parent.mkdir(exist_ok=True)
    fig.savefig(OUT, dpi=DPI, facecolor="white")
    print(f"Saved → {OUT}  ({W_PX}×{H_PX} px @ {DPI} DPI)")
    plt.close(fig)


if __name__ == "__main__":
    main()
