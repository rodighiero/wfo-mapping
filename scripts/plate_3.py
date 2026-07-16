"""
scripts/plate_3.py — Panel 3 of the opening triptych: "Every rank".

Plates 1–2 followed one plant down its own descent. Plate 3 pulls back to the
whole scaffold: the 25 Linnaean levels the World Flora Online backbone actually
uses, kingdom → subform, each with a census of how many taxa live at that rank
(1 kingdom … 382,386 species … 1 subform). A single thread on the left is
Nymphaea alba, picked out on the seven rungs it occupies — and passing, ghosted,
through the eighteen it skips (it has no class, no suborder, no tribe, no
section). One plant touches seven of twenty-five levels.

A cut engraving of the open flower (Scheuchzer, TAB. CCXCIX) is the plate's emblem.

Reads:  data/nodes.parquet (rank census) + data/plants/nymphaea_alba.json (the path)
Writes: renders/plate_3.png               (A3 portrait, 300 DPI)

Usage (from project root): python scripts/plate_3.py
"""

import json
import math
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from matplotlib.patches import Rectangle
from PIL import Image

RECORD_JSON = Path("data/plants/nymphaea_alba.json")
NODES       = Path("data/nodes.parquet")
OUT         = Path("renders/plate_3.png")
CUTOUT_DIR  = Path("references/books/scheuchzer/cutouts")

# ── Master canvas: A3 portrait @ 300 DPI ───────────────────────────────────────
DPI = 300
W_PX, H_PX = 3508, 4961
FIGSIZE = (W_PX / DPI, H_PX / DPI)

# ── Palette (shared with plates 1–2) ───────────────────────────────────────────
PAPER = "#f3efe3"
INK   = "#2b2622"
FADED = "#9a9186"
OLIVE = "#5f6f52"
STONE = "#4a443d"

SERIF = "DejaVu Serif"
MONO  = "DejaVu Sans Mono"

# The Linnaean sequence of ranks, coarse → fine (level = index). Mirrors
# scripts/build_tree.py; `prole` (1 taxon) sits outside it and is noted in the caption.
RANK_ORDER = [
    "kingdom", "subkingdom", "phylum", "class", "subclass",
    "superorder", "order", "suborder", "family", "subfamily",
    "supertribe", "tribe", "subtribe", "genus", "subgenus",
    "section", "subsection", "series", "subseries", "species",
    "subspecies", "variety", "subvariety", "form", "subform",
]


def place_cutout(fig, name, left, bottom, height_frac):
    """Overlay a transparent Scheuchzer cutout, aspect preserved (box sized to match)."""
    img = np.asarray(Image.open(CUTOUT_DIR / name).convert("RGBA"))
    h, w = img.shape[:2]
    width_frac = height_frac * (H_PX / W_PX) * (w / h)
    ax = fig.add_axes([left, bottom, width_frac, height_frac], zorder=6)
    ax.imshow(img, interpolation="lanczos")
    ax.axis("off")
    return ax


def main() -> None:
    data = json.loads(RECORD_JSON.read_text(encoding="utf-8"))
    rec  = data["record"]
    # alba's own label at each rank it occupies
    alba = {n["rank"]: n["label"] for n in data["lineage"]}

    counts = pd.read_parquet(NODES)["rank"].value_counts()
    rows = [(r, int(counts.get(r, 0))) for r in RANK_ORDER]
    total_levels = len(RANK_ORDER)
    occupied = sum(r in alba for r, _ in rows)
    logmax = math.log10(max(c for _, c in rows) + 1)   # species, 382,386 — full-scale

    fig = plt.figure(figsize=FIGSIZE, dpi=DPI)
    fig.patch.set_facecolor(PAPER)
    ax = fig.add_axes([0, 0, 1, 1]); ax.set_xlim(0, 1); ax.set_ylim(0, 1); ax.axis("off")
    T = ax.text

    L, R = 0.06, 0.94

    # ── Header ─────────────────────────────────────────────────────────────────
    T(L, 0.958, "III  ·  EVERY RANK", family=SERIF, fontsize=14, color=OLIVE,
      weight="bold", va="center")
    T(L, 0.910, rec["scientificName"], family=SERIF, fontsize=50, style="italic",
      color=INK, va="center")
    T(L, 0.879, f"the classification's {total_levels} levels — one plant occupies "
                f"{occupied}",
      family=SERIF, fontsize=19, color=FADED, va="center")
    ax.plot([L, R], [0.863, 0.863], color=INK, lw=1.1)

    T(L, 0.812, "THE RANK LADDER", family=SERIF, fontsize=14, color=OLIVE,
      weight="bold", va="center")
    T(L + 0.235, 0.812, "· every level of the whole taxonomy — taxa at each rank, log-scaled",
      family=SERIF, fontsize=12, style="italic", color=FADED, va="center")

    # ── The ladder — 25 rungs ──────────────────────────────────────────────────
    x_thr, x_lvl, x_rank, x_node = 0.050, 0.075, 0.115, 0.265
    x_bar0, BARW, BH, MINW = 0.470, 0.360, 0.014, 0.004
    Y0, STEP = 0.775, 0.0272
    ys = [Y0 - i * STEP for i in range(len(rows))]

    # alba's thread: faint full rail, solid through the rungs she occupies
    occ_ys = [ys[i] for i, (r, _) in enumerate(rows) if r in alba]
    ax.plot([x_thr, x_thr], [ys[0], ys[-1]], color=FADED, lw=0.8, alpha=0.5, zorder=1)
    ax.plot([x_thr, x_thr], [occ_ys[0], occ_ys[-1]], color=INK, lw=1.4, zorder=2)

    for i, (rank, c) in enumerate(rows):
        y = ys[i]
        here = rank in alba
        w = max(BARW * math.log10(c + 1) / logmax, MINW)   # log-scaled

        # census bar (log-scaled); alba's rungs in ink, the rest olive
        ax.add_patch(Rectangle((x_bar0, y - BH / 2), w, BH,
                               facecolor=INK if here else OLIVE,
                               alpha=1.0 if here else 0.75, edgecolor="none"))
        # count, right-aligned
        T(R, y, f"{c:,}", va="center", ha="right", family=MONO, fontsize=9.5,
          color=INK if here else STONE)

        # level index + rank name
        T(x_lvl, y, f"{i:02d}", va="center", family=MONO, fontsize=8.5, color=FADED)
        T(x_rank, y, rank.upper() if here else rank, va="center", family=SERIF,
          fontsize=12.5 if here else 11,
          color=INK if here else "#8a8276",
          weight="bold" if here else "normal")

        # alba's own node on the rungs she occupies + a marker on the thread
        if here:
            ax.plot([x_thr], [y], marker="o", ms=5, color=INK, zorder=3)
            T(x_node, y, alba[rank], va="center", family=SERIF, fontsize=12.5,
              style="italic", color=STONE)

    # ── Reading note ───────────────────────────────────────────────────────────
    yb = 0.088
    ax.plot([L, R], [yb + 0.028, yb + 0.028], color=INK, lw=1.1)
    T(L, yb, f"{occupied} OF {total_levels}", family=SERIF, fontsize=15, color=OLIVE,
      weight="bold", va="center")
    T(L + 0.135, yb, "· the thread touches kingdom, subkingdom, phylum, order, "
                     "family, genus, species —",
      family=SERIF, fontsize=11.5, style="italic", color=FADED, va="center")
    T(L + 0.135, yb - 0.026, "the other eighteen levels it never uses.",
      family=SERIF, fontsize=11.5, style="italic", color=FADED, va="center")

    place_cutout(fig, "nymphaea_open_flower.png", left=0.795, bottom=0.872,
                 height_frac=0.092)

    # ── Provenance caption ─────────────────────────────────────────────────────
    T(L, 0.030, f"World Flora Online — Plant List June 2026  ·  {rec['taxonID']}  ·  "
                f"taxa per rank across the backbone  ·  (+1 'prole', outside the sequence)",
      family=MONO, fontsize=9.5, color=FADED, va="center")

    OUT.parent.mkdir(exist_ok=True)
    fig.savefig(OUT, dpi=DPI, facecolor=PAPER)
    print(f"Saved → {OUT}  ({W_PX}×{H_PX} px @ {DPI} DPI)")
    plt.close(fig)


if __name__ == "__main__":
    main()
