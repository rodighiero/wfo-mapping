"""
scripts/plate_1.py — Panel 1 of the opening triptych: "One plant".

A single water lily reduced to its 2026 World Flora Online record: the
lineage as a descending spine, the database label beside it, the discarded
names below. No picture of the plant — only its database shadow.

Reads:  data/plants/nymphaea_alba.json   (scripts/plant_record.py)
Writes: renders/plate_1.png               (A3 portrait, 300 DPI)

Usage (from project root): python scripts/plate_1.py
"""

import json
import textwrap
from pathlib import Path

import matplotlib.pyplot as plt

RECORD_JSON = Path("data/plants/nymphaea_alba.json")
OUT         = Path("renders/plate_1.png")

# ── Master canvas: A3 portrait @ 300 DPI ───────────────────────────────────────
DPI = 300
W_PX, H_PX = 3508, 4961
FIGSIZE = (W_PX / DPI, H_PX / DPI)
ASPECT  = H_PX / W_PX          # figure-space vertical:horizontal correction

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
    T(L, 0.958, "I  ·  ONE PLANT", family=SERIF, fontsize=14, color=OLIVE, weight="bold")
    T(L, 0.912, rec["scientificName"], family=SERIF, fontsize=50, style="italic", color=INK)
    subtitle = f"{rec.get('scientificNameAuthorship','')}   ·   {rec['family']}   ·   {rec['taxonRank']}"
    T(L, 0.882, subtitle, family=SERIF, fontsize=19, color=FADED)
    fig.add_artist(plt.Line2D([L, R], [0.866, 0.866], color=INK, lw=1.1,
                              transform=fig.transFigure))

    x0 = 0.585                                  # right column left edge
    key_x = x0 + 0.115                          # keys right-aligned here
    val_x = x0 + 0.130                          # values left-aligned here

    # ── Lineage — the descending spine (fills the left column) ─────────────────
    T(L, 0.812, "LINEAGE", family=SERIF, fontsize=14, color=OLIVE, weight="bold")
    y0, step = 0.752, 0.066
    stem_x = L + 0.012
    fig.add_artist(plt.Line2D([stem_x, stem_x], [y0 + 0.006, y0 - (len(lineage) - 1) * step],
                              color=FADED, lw=0.8, transform=fig.transFigure))
    for i, node in enumerate(lineage):
        y = y0 - i * step
        indent = L + 0.030 + i * 0.018          # each rank steps inward
        is_sp = node["rank"] == "species"
        fig.add_artist(plt.Line2D([stem_x, indent - 0.008], [y, y],
                                  color=FADED, lw=0.8, transform=fig.transFigure))
        T(indent, y + 0.014, node["rank"].upper(), family=MONO, fontsize=9.5, color=FADED)
        T(indent, y - 0.006, node["label"], family=SERIF,
          fontsize=26 if is_sp else 21,
          style="italic" if is_sp else "normal",
          color=INK if is_sp else "#4a443d")

    # ── Record — the database label ────────────────────────────────────────────
    T(x0, 0.812, "RECORD", family=SERIF, fontsize=14, color=OLIVE, weight="bold")
    y = 0.760
    rows = [
        ("wfo id",      rec.get("taxonID", "—")),
        ("status",      rec.get("taxonomicStatus", "—")),
        ("nomencl.",    rec.get("nomenclaturalStatus", "—")),
        ("published",   rec.get("namePublishedIn", "—")),
        ("source",      rec.get("source", "—")),
        ("created",     rec.get("created", "—")),
        ("modified",    rec.get("modified", "—")),
    ]
    for key, val in rows:
        T(key_x, y, key, family=MONO, fontsize=10, color=FADED, ha="right")
        lines = textwrap.wrap(val, width=34) or [""]
        for j, ln in enumerate(lines):
            T(val_x, y - j * 0.018, ln, family=MONO, fontsize=10, color=INK, ha="left")
        y -= 0.024 + (len(lines) - 1) * 0.018

    # ── Synonyms — the discarded names (full width, below) ─────────────────────
    fig.add_artist(plt.Line2D([L, R], [0.278, 0.278], color=INK, lw=1.1,
                              transform=fig.transFigure))
    T(L, 0.250, "SYNONYMS", family=SERIF, fontsize=14, color=OLIVE, weight="bold")
    y = 0.212
    for s in synonyms:
        T(L + 0.015, y, s["scientificName"], family=SERIF, fontsize=19, style="italic", color=FADED)
        T(L + 0.320, y, s["authorship"], family=SERIF, fontsize=14, color=FADED)
        y -= 0.038

    # ── Provenance caption ─────────────────────────────────────────────────────
    T(L, 0.040, f"World Flora Online — Plant List June 2026 · {rec['taxonID']} · rev. {rec['modified']}",
      family=MONO, fontsize=9.5, color=FADED)

    OUT.parent.mkdir(exist_ok=True)
    fig.savefig(OUT, dpi=DPI, facecolor=PAPER)
    print(f"Saved → {OUT}  ({W_PX}×{H_PX} px @ {DPI} DPI)")
    plt.close(fig)


if __name__ == "__main__":
    main()
