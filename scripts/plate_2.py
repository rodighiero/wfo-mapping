"""
scripts/plate_2.py — Panel 2 of the opening triptych: "Among its kin".

Where plate 1 held one plant still and complete, plate 2 lets go of it into
its relations. Three movements, all drawn from the tree (scripts/build_tree.py):

  · THE DESCENT — a containment funnel, log-scaled, from all 414,820 plant
    species down through seven ranks to this single one. Most of the flora
    falls away in a single step (Angiosperms → Nymphaeales).
  · THE GENUS — the 72 sibling species of Nymphaea, one field, with alba
    picked out: one of seventy-three.
  · IT DIVIDES — and the "one plant" is not a leaf after all; it splits into
    two subspecies. Comprehension by neighbourhood and abundance — the cost
    is descent, which a later tree plate will pay back.

A cut engraving of the bloom (Scheuchzer, TAB. CCXCIX) sits in the funnel's
open right, an emblem for the genus.

Reads:  data/plants/nymphaea_alba.json   (scripts/plant_record.py, "relations")
Writes: renders/plate_2.png               (A3 portrait, 300 DPI)

Usage (from project root): python scripts/plate_2.py
"""

import json
import math
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
from matplotlib.patches import Rectangle
from PIL import Image

RECORD_JSON = Path("data/plants/nymphaea_alba.json")
OUT         = Path("renders/plate_2.png")
CUTOUT_DIR  = Path("references/books/scheuchzer/cutouts")

# ── Master canvas: A3 portrait @ 300 DPI ───────────────────────────────────────
DPI = 300
W_PX, H_PX = 3508, 4961
FIGSIZE = (W_PX / DPI, H_PX / DPI)


def place_cutout(fig, name, left, bottom, height_frac):
    """Overlay a transparent Scheuchzer cutout, aspect preserved (box sized to match)."""
    img = np.asarray(Image.open(CUTOUT_DIR / name).convert("RGBA"))
    h, w = img.shape[:2]
    width_frac = height_frac * (H_PX / W_PX) * (w / h)
    ax = fig.add_axes([left, bottom, width_frac, height_frac], zorder=6)
    ax.imshow(img, interpolation="lanczos")
    ax.axis("off")
    return ax

# ── Palette (shared with plate 1) ──────────────────────────────────────────────
PAPER = "#f3efe3"
INK   = "#2b2622"
FADED = "#9a9186"
OLIVE = "#5f6f52"
STONE = "#4a443d"

SERIF = "DejaVu Serif"
MONO  = "DejaVu Sans Mono"


def main() -> None:
    data     = json.loads(RECORD_JSON.read_text(encoding="utf-8"))
    rec      = data["record"]
    lineage  = data["lineage"]
    rel      = data["relations"]

    fig = plt.figure(figsize=FIGSIZE, dpi=DPI)
    fig.patch.set_facecolor(PAPER)
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.axis("off")
    T = ax.text  # shorthand (data coords == figure fraction)

    L, R = 0.06, 0.94

    # ── Header ─────────────────────────────────────────────────────────────────
    T(L, 0.958, "II  ·  AMONG ITS KIN", family=SERIF, fontsize=14, color=OLIVE,
      weight="bold", va="center")
    T(L, 0.910, rec["scientificName"], family=SERIF, fontsize=50, style="italic",
      color=INK, va="center")
    T(L, 0.879, f"one species among {rel['total_leaves']:,}  ·  "
                f"{rel['total_nodes']:,} nodes in the tree",
      family=SERIF, fontsize=19, color=FADED, va="center")
    ax.plot([L, R], [0.863, 0.863], color=INK, lw=1.1)

    # ── The descent — a containment funnel (log-scaled widths) ─────────────────
    T(L, 0.812, "THE DESCENT", family=SERIF, fontsize=14, color=OLIVE,
      weight="bold", va="center")
    T(L + 0.145, 0.812, "· the flora narrowing, rank by rank, to one plant",
      family=SERIF, fontsize=12, style="italic", color=FADED, va="center")

    logmax = math.log10(max(lineage[0]["n_leaves"], 1))
    HALF, BH, Y0, STEP, cx = 0.42, 0.016, 0.760, 0.052, 0.5
    prev = None
    for i, node in enumerate(lineage):
        y = Y0 - i * STEP
        n = node["n_leaves"]
        half = HALF * math.log10(max(n, 1)) / logmax
        is_sp = node["rank"] == "species"
        # faint connectors between successive bars — the funnel's sloping walls
        if prev is not None:
            py, ph = prev
            ax.plot([cx - ph, cx - half], [py - BH / 2, y + BH / 2], color=FADED, lw=0.6)
            ax.plot([cx + ph, cx + half], [py - BH / 2, y + BH / 2], color=FADED, lw=0.6)
        ax.add_patch(Rectangle((cx - half, y - BH / 2), 2 * half, BH,
                               facecolor=INK if is_sp else OLIVE, edgecolor="none"))
        T(cx, y + BH / 2 + 0.008,
          f"{node['rank'].upper()}    {node['label']}    {n:,}",
          ha="center", va="bottom", family=SERIF, fontsize=12.5,
          style="italic" if is_sp else "normal",
          color=INK if is_sp else STONE)
        prev = (y, half)

    # the great fall, annotated between phylum and order (largest drop)
    drops = [(lineage[j]["n_leaves"] / max(lineage[j + 1]["n_leaves"], 1), j)
             for j in range(len(lineage) - 1)]
    factor, j = max(drops)
    y_gap = (Y0 - j * STEP + Y0 - (j + 1) * STEP) / 2
    T(0.895, y_gap, f"×{factor:,.0f}\nfalls away", ha="right", va="center",
      family=MONO, fontsize=10, color=FADED, linespacing=1.3)

    # ── The genus — the 72 kin as one field, alba picked out ───────────────────
    sibs = sorted(rel["siblings"]["names"] + [rec["scientificName"]])
    prefix = rel["genus"] + " "
    entries = [(s.replace(prefix, "", 1), s == rec["scientificName"]) for s in sibs]

    T(L, 0.402, f"THE GENUS {rel['genus'].upper()}", family=SERIF, fontsize=14,
      color=OLIVE, weight="bold", va="center")
    T(L + 0.32, 0.402, f"· {len(entries)} species, alba among them",
      family=SERIF, fontsize=12, style="italic", color=FADED, va="center")

    NCOL, top, rowh = 6, 0.366, 0.0166
    per = math.ceil(len(entries) / NCOL)
    colw = (R - L) / NCOL
    for idx, (ep, mine) in enumerate(entries):
        c, r_ = divmod(idx, per)
        x, y = L + c * colw, top - r_ * rowh
        if mine:
            ax.add_patch(Rectangle((x - 0.006, y - 0.007), colw - 0.01, 0.015,
                                   facecolor="#e7e0cf", edgecolor="none"))
        T(x, y, ep, family=SERIF, fontsize=10.5, style="italic", va="center",
          color=INK if mine else "#6b6459", weight="bold" if mine else "normal")

    # ── It divides — the "one plant" is itself two subspecies ──────────────────
    children = rel["children"]
    yb = 0.108
    ax.plot([L, R], [yb + 0.028, yb + 0.028], color=INK, lw=1.1)
    T(L, yb, "IT DIVIDES ONCE MORE", family=SERIF, fontsize=14, color=OLIVE,
      weight="bold", va="center")
    T(L + 0.31, yb, f"· itself splits in {len(children)} —",
      family=SERIF, fontsize=12, style="italic", color=FADED, va="center")
    x = L + 0.52
    for ch in children:
        short = ch["label"].replace(rec["scientificName"] + " ", "")
        T(x, yb, short, family=SERIF, fontsize=14, style="italic",
          color=STONE, va="center")
        x += 0.19

    # ── The bloom — a cut engraving set in the funnel's open right ─────────────
    place_cutout(fig, "nymphaea_bloom_topright_rosette.png", left=0.700,
                 bottom=0.420, height_frac=0.120)

    # ── Provenance caption ─────────────────────────────────────────────────────
    T(L, 0.040, f"World Flora Online — Plant List June 2026  ·  "
                f"genus {rel['genus']}  ·  {rec['taxonID']}  ·  n_leaves per rank",
      family=MONO, fontsize=9.5, color=FADED, va="center")

    OUT.parent.mkdir(exist_ok=True)
    fig.savefig(OUT, dpi=DPI, facecolor=PAPER)
    print(f"Saved → {OUT}  ({W_PX}×{H_PX} px @ {DPI} DPI)")
    plt.close(fig)


if __name__ == "__main__":
    main()
