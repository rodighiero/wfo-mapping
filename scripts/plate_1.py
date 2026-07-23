"""
scripts/plate_1.py — Plate 1: the complete record.

A single water lily reduced to its 2026 World Flora Online record — information
design only, flat black on white: no palette, no serif/mono type, no engraving,
no decorative header/subtitle/rule/reading-note/provenance prose. What is shown:

  · the lineage as a nested descending spine (rank → label, species picked out)
  · the discarded synonyms
  · the editorial note (taxonRemarks)
  · the COMPLETE Darwin Core row — all 29 fields, in the archive's own order,
    empties shown as "—", coded fields glossed underneath

Reads:  data/plants/nymphaea_alba.json   (scripts/plant_record.py)
Writes: flora-atlas/output/plate_1.png

Usage (from repo root): python flora-atlas/scripts/plate_1.py
"""

import json
import re
import textwrap
from pathlib import Path

import matplotlib.pyplot as plt

RECORD_JSON = Path("data/plants/nymphaea_alba.json")
OUT         = Path("flora-atlas/output/plate_1.png")

DPI = 150
W_PX, H_PX = 4961, 3508
FIGSIZE = (W_PX / DPI, H_PX / DPI)

BLACK = "#000000"
GREY  = "#999999"


def main() -> None:
    data     = json.loads(RECORD_JSON.read_text(encoding="utf-8"))
    rec      = data["record"]
    lineage  = data["lineage"]
    synonyms = data["synonyms"]

    fig = plt.figure(figsize=FIGSIZE, dpi=DPI)
    ax = fig.add_axes([0, 0, 1, 1]); ax.set_xlim(0, 1); ax.set_ylim(0, 1); ax.axis("off")
    T = ax.text

    L = 0.045

    # subject (the record's identity — data, not decoration)
    T(L, 0.945, rec["scientificName"], fontsize=36, color=BLACK, va="center")

    # ── Lineage — nested descending spine (left column) ────────────────────────
    T(L, 0.870, "LINEAGE", fontsize=19, color=BLACK, va="center")
    y0, step = 0.805, 0.048
    for i, node in enumerate(lineage):
        y = y0 - i * step
        indent = L + 0.020 + i * 0.011
        is_sp = node["rank"] == "species"
        T(indent, y + 0.012, node["rank"].upper(), fontsize=12, color=GREY)
        T(indent, y - 0.006, node["label"], fontsize=21 if is_sp else 17,
          color=BLACK if is_sp else GREY,
          weight="bold" if is_sp else "normal")

    # ── Synonyms ───────────────────────────────────────────────────────────────
    T(L, 0.380, "SYNONYMS", fontsize=19, color=BLACK)
    y = 0.338
    for s in synonyms:
        T(L + 0.012, y, s["scientificName"], fontsize=17, color=GREY)
        T(L + 0.185, y, s["authorship"], fontsize=14, color=GREY)
        y -= 0.034

    # ── Editorial note ─────────────────────────────────────────────────────────
    remarks = rec.get("taxonRemarks", "")
    if remarks:
        T(L, 0.215, "EDITORIAL NOTE", fontsize=19, color=BLACK)
        yy = 0.173
        for ln in textwrap.wrap(remarks, width=42):
            T(L, yy, ln, fontsize=14, color=BLACK)
            yy -= 0.023

    # ── Decodings — coded fields spelled out ───────────────────────────────────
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

    # ── The complete Darwin Core row — every field, split across two columns ────
    T(0.375, 0.870, f"RECORD — {len(rec)} FIELDS", fontsize=19, color=BLACK)
    items = list(rec.items())
    half  = (len(items) + 1) // 2                      # first column gets the extra
    STEP, WRAP, GLOSS = 0.0212, 0.0158, 0.0184
    columns = [
        (0.510, 0.525, items[:half]),                  # (key right-edge, value left-edge)
        (0.815, 0.830, items[half:]),
    ]
    for rx_key, rx_val, chunk in columns:
        y = 0.815
        for key, val in chunk:
            T(rx_key, y, key, fontsize=12, color=GREY, ha="right")
            if key == "taxonRemarks":
                T(rx_val, y, "→ editorial note", fontsize=13, color=GREY, ha="left")
                y -= STEP
            elif not val:
                T(rx_val, y, "—", fontsize=13, color=GREY, ha="left")
                y -= STEP
            else:
                wrapped = textwrap.wrap(val, width=40)
                for j, ln in enumerate(wrapped):
                    T(rx_val, y - j * WRAP, ln, fontsize=13, color=BLACK, ha="left")
                y -= STEP + (len(wrapped) - 1) * WRAP
                if key in glosses:
                    T(rx_val, y + 0.007, glosses[key], fontsize=13, color=BLACK, ha="left")
                    y -= GLOSS

    OUT.parent.mkdir(exist_ok=True)
    fig.savefig(OUT, dpi=DPI, facecolor="white")
    print(f"Saved → {OUT}  ({W_PX}×{H_PX} px @ {DPI} DPI)")
    plt.close(fig)


if __name__ == "__main__":
    main()
