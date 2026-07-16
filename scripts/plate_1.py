"""
scripts/plate_1.py — Panel 1 of the opening triptych: "One plant".

A single water lily reduced to its 2026 World Flora Online record. Left: the
lineage as a compact descending spine, the discarded synonyms, the editor's
own note. Right: the complete Darwin Core row — every one of the 29 fields
the archive stores, in its own column order, empties included. Anchoring the
lower-left, the plant itself — a cut engraving (Scheuchzer, TAB. CCXCIX) —
set against its database shadow.

Reads:  data/plants/nymphaea_alba.json   (scripts/plant_record.py)
Writes: renders/plate_1.png               (A3 portrait, 300 DPI)

Usage (from project root): python scripts/plate_1.py
"""

import json
import re
import textwrap
from pathlib import Path

import matplotlib.pyplot as plt
import numpy as np
from PIL import Image

RECORD_JSON = Path("data/plants/nymphaea_alba.json")
OUT         = Path("renders/plate_1.png")
CUTOUT_DIR  = Path("references/books/scheuchzer/cutouts")

# ── Master canvas: A3 portrait @ 300 DPI ───────────────────────────────────────
DPI = 300
W_PX, H_PX = 3508, 4961
FIGSIZE = (W_PX / DPI, H_PX / DPI)
ASPECT  = H_PX / W_PX          # figure-space vertical:horizontal correction


def place_cutout(fig, name, left, bottom, height_frac):
    """Overlay a transparent Scheuchzer cutout, aspect preserved (box sized to match)."""
    img = np.asarray(Image.open(CUTOUT_DIR / name).convert("RGBA"))
    h, w = img.shape[:2]
    width_frac = height_frac * (H_PX / W_PX) * (w / h)
    ax = fig.add_axes([left, bottom, width_frac, height_frac], zorder=6)
    ax.imshow(img, interpolation="lanczos")
    ax.axis("off")
    return ax

# ── Palette (warm paper, brown ink) ────────────────────────────────────────────
PAPER = "#f3efe3"
INK   = "#2b2622"
FADED = "#9a9186"
OLIVE = "#5f6f52"

SERIF = "DejaVu Serif"
MONO  = "DejaVu Sans Mono"


def main() -> None:
    data     = json.loads(RECORD_JSON.read_text(encoding="utf-8"))
    rec      = data["record"]
    lineage  = data["lineage"]
    synonyms = data["synonyms"]

    fig = plt.figure(figsize=FIGSIZE, dpi=DPI)
    fig.patch.set_facecolor(PAPER)
    T = fig.text  # shorthand

    L = 0.06       # left margin
    R = 0.94       # right margin

    # ── Header ─────────────────────────────────────────────────────────────────
    T(L, 0.958, "I  ·  ONE PLANT", family=SERIF, fontsize=14, color=OLIVE,
      weight="bold", va="center")
    T(L, 0.910, rec["scientificName"], family=SERIF, fontsize=50, style="italic",
      color=INK, va="center")
    subtitle = f"{rec.get('scientificNameAuthorship','')}   ·   {rec['family']}   ·   {rec['taxonRank']}"
    T(L, 0.879, subtitle, family=SERIF, fontsize=19, color=FADED, va="center")
    fig.add_artist(plt.Line2D([L, R], [0.863, 0.863], color=INK, lw=1.1,
                              transform=fig.transFigure))

    # ── Lineage — compact descending spine (left) ─────────────────────────────
    T(L, 0.812, "LINEAGE", family=SERIF, fontsize=14, color=OLIVE, weight="bold")
    y0, step = 0.756, 0.048
    stem_x = L + 0.010
    fig.add_artist(plt.Line2D([stem_x, stem_x], [y0 + 0.004, y0 - (len(lineage) - 1) * step],
                              color=FADED, lw=0.8, transform=fig.transFigure))
    for i, node in enumerate(lineage):
        y = y0 - i * step
        indent = L + 0.026 + i * 0.013          # each rank steps inward
        is_sp = node["rank"] == "species"
        fig.add_artist(plt.Line2D([stem_x, indent - 0.006], [y, y],
                                  color=FADED, lw=0.8, transform=fig.transFigure))
        T(indent, y + 0.010, node["rank"].upper(), family=MONO, fontsize=8, color=FADED)
        T(indent, y - 0.004, node["label"], family=SERIF,
          fontsize=18 if is_sp else 14,
          style="italic" if is_sp else "normal",
          color=INK if is_sp else "#4a443d")

    # ── Synonyms — the discarded names (left, under the lineage) ───────────────
    T(L, 0.430, "SYNONYMS", family=SERIF, fontsize=14, color=OLIVE, weight="bold")
    y = 0.394
    for s in synonyms:
        T(L + 0.012, y, s["scientificName"], family=SERIF, fontsize=16, style="italic", color=FADED)
        T(L + 0.250, y, s["authorship"], family=SERIF, fontsize=12, color=FADED)
        y -= 0.032

    # ── Editorial note — the human hand inside the record (left) ───────────────
    remarks = rec.get("taxonRemarks", "")
    if remarks:
        T(L, 0.300, "EDITORIAL NOTE", family=SERIF, fontsize=14, color=OLIVE, weight="bold")
        yy = 0.264
        for ln in textwrap.wrap(remarks, width=48):
            T(L, yy, ln, family=MONO, fontsize=9.5, color="#4a443d")
            yy -= 0.019

    # ── Decodings — the coded fields spelled out (gloss under the raw value) ───
    GROUPS  = {"A": "Angiosperms", "G": "Gymnosperms", "P": "Pteridophytes", "B": "Bryophytes"}
    AUTHORS = {"L.": "Carl Linnaeus"}
    WORKS   = {"Sp. Pl.": "Species Plantarum"}
    glosses = {}
    if rec.get("majorGroup") in GROUPS:
        glosses["majorGroup"] = GROUPS[rec["majorGroup"]]
    if rec.get("scientificNameAuthorship") in AUTHORS:
        glosses["scientificNameAuthorship"] = AUTHORS[rec["scientificNameAuthorship"]]
    m = re.match(r"(.+?)\s*:\s*([\d–\-]+)\s*\((\d{4})\)", rec.get("namePublishedIn", ""))
    if m:
        work = WORKS.get(m.group(1).strip(), m.group(1).strip())
        glosses["namePublishedIn"] = f"{work} · p. {m.group(2)} · {m.group(3)}"

    # ── The row — every Darwin Core field, in the archive's own order (right) ──
    rx_key, rx_val = 0.640, 0.655
    T(0.505, 0.812, "RECORD", family=SERIF, fontsize=14, color=OLIVE, weight="bold")
    T(0.505, 0.786, "the complete row · 29 Darwin Core fields, decoded",
      family=SERIF, fontsize=11, style="italic", color=FADED)
    y = 0.752
    for key, val in rec.items():
        T(rx_key, y, key, family=MONO, fontsize=8, color=FADED, ha="right")
        if key == "taxonRemarks":
            T(rx_val, y, "→ editorial note", family=MONO, fontsize=8.5, color=OLIVE, ha="left")
            y -= 0.0182
        elif not val:
            T(rx_val, y, "—", family=MONO, fontsize=8.5, color=FADED, ha="left")
            y -= 0.0182
        else:
            wrapped = textwrap.wrap(val, width=42)
            for j, ln in enumerate(wrapped):
                T(rx_val, y - j * 0.0135, ln, family=MONO, fontsize=8.5, color=INK, ha="left")
            y -= 0.0182 + (len(wrapped) - 1) * 0.0135
            if key in glosses:
                T(rx_val, y + 0.006, glosses[key], family=SERIF, fontsize=9,
                  style="italic", color=OLIVE, ha="left")
                y -= 0.017

    # ── The plant itself — a cut engraving, anchoring the lower-left ────────────
    place_cutout(fig, "nymphaea_main_plant.png", left=0.055, bottom=0.052,
                 height_frac=0.130)

    # ── Provenance caption ─────────────────────────────────────────────────────
    T(L, 0.040, f"World Flora Online — Plant List June 2026 · {rec['taxonID']} · rev. {rec['modified']}",
      family=MONO, fontsize=9.5, color=FADED, va="center")

    OUT.parent.mkdir(exist_ok=True)
    fig.savefig(OUT, dpi=DPI, facecolor=PAPER)
    print(f"Saved → {OUT}  ({W_PX}×{H_PX} px @ {DPI} DPI)")
    plt.close(fig)


if __name__ == "__main__":
    main()
