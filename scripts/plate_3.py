"""
scripts/plate_3.py — Plate 3: every rank.

The whole scaffold a single name is suspended inside — information design only,
flat black on white: no palette, no serif/mono type, no engraving, no decorative
header/subtitle/rule/reading-note/provenance prose. What is shown:

  · THE RANK LADDER — all 25 Linnaean levels, coarse → fine, each with its
    census bar, width ∝ log(taxa at that rank), and the count.
  · alba's thread — a vertical rail marked at the 7 rungs she occupies and
    ghosted (unmarked) through the 18 she skips, her own label at each rung.

Reads:  data/nodes.parquet (rank census) + data/plants/nymphaea_alba.json (path)
Writes: flora-atlas/output/plate_3.png

Usage (from repo root): python flora-atlas/scripts/plate_3.py
"""

import json
import math
from pathlib import Path

import matplotlib.pyplot as plt
import pandas as pd
from matplotlib.patches import Rectangle

RECORD_JSON = Path("data/plants/nymphaea_alba.json")
NODES       = Path("data/nodes.parquet")
OUT         = Path("flora-atlas/output/plate_3.png")

DPI = 150
W_PX, H_PX = 4961, 3508
FIGSIZE = (W_PX / DPI, H_PX / DPI)

BLACK = "#000000"
GREY  = "#999999"

RANK_ORDER = [
    "kingdom", "subkingdom", "phylum", "class", "subclass",
    "superorder", "order", "suborder", "family", "subfamily",
    "supertribe", "tribe", "subtribe", "genus", "subgenus",
    "section", "subsection", "series", "subseries", "species",
    "subspecies", "variety", "subvariety", "form", "subform",
]


def main() -> None:
    data = json.loads(RECORD_JSON.read_text(encoding="utf-8"))
    rec  = data["record"]
    alba = {n["rank"]: n["label"] for n in data["lineage"]}

    counts = pd.read_parquet(NODES)["rank"].value_counts()
    rows = [(r, int(counts.get(r, 0))) for r in RANK_ORDER]
    total_levels = len(RANK_ORDER)
    occupied = sum(r in alba for r, _ in rows)
    logmax = math.log10(max(c for _, c in rows) + 1)

    fig = plt.figure(figsize=FIGSIZE, dpi=DPI)
    ax = fig.add_axes([0, 0, 1, 1]); ax.set_xlim(0, 1); ax.set_ylim(0, 1); ax.axis("off")
    T = ax.text

    L, R = 0.045, 0.955
    T(L, 0.945, f"THE RANK LADDER — {occupied} OF {total_levels} LEVELS OCCUPIED",
      fontsize=28, color=BLACK, va="center")

    x_thr, x_lvl, x_rank, x_node = 0.045, 0.062, 0.095, 0.225
    x_bar0, BARW, BH, MINW = 0.470, 0.400, 0.014, 0.004
    Y0, STEP = 0.875, 0.0328
    ys = [Y0 - i * STEP for i in range(len(rows))]

    # alba's thread: faint full rail, solid through the rungs she occupies
    occ_ys = [ys[i] for i, (r, _) in enumerate(rows) if r in alba]
    ax.plot([x_thr, x_thr], [ys[0], ys[-1]], color=GREY, lw=0.8, zorder=1)
    ax.plot([x_thr, x_thr], [occ_ys[0], occ_ys[-1]], color=BLACK, lw=1.4, zorder=2)

    for i, (rank, c) in enumerate(rows):
        y = ys[i]
        here = rank in alba
        w = max(BARW * math.log10(c + 1) / logmax, MINW)

        ax.add_patch(Rectangle((x_bar0, y - BH / 2), w, BH,
                               facecolor=BLACK if here else GREY, edgecolor="none"))
        T(R, y, f"{c:,}", va="center", ha="right", fontsize=14,
          color=BLACK if here else GREY)
        T(x_lvl, y, f"{i:02d}", va="center", fontsize=13, color=GREY)
        T(x_rank, y, rank.upper() if here else rank, va="center",
          fontsize=18 if here else 16, color=BLACK if here else GREY,
          weight="bold" if here else "normal")

        if here:
            ax.plot([x_thr], [y], marker="o", ms=7, color=BLACK, zorder=3)
            T(x_node, y, alba[rank], va="center", fontsize=18, color=BLACK)

    OUT.parent.mkdir(exist_ok=True)
    fig.savefig(OUT, dpi=DPI, facecolor="white")
    print(f"Saved → {OUT}  ({W_PX}×{H_PX} px @ {DPI} DPI)")
    plt.close(fig)


if __name__ == "__main__":
    main()
