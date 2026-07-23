"""
scripts/plate_6.py — Plate 6: the order, mapped.

The same lens as plates 4–5 — containment / circle-packing — held constant and
widened one step further, from the family to the whole order. The nesting now
runs three deep: families holding genera holding species. Information design
only, flat black on white: no palette, no serif type, no engraving, no
decorative prose. What is shown:

  · every species of the order Nymphaeales, nested by containment — families
    holding genera holding species; circle AREA ∝ n_leaves (the terminal names
    it contains).
  · the families and larger genera named; the species mass left unlabelled —
    individual legibility now all but gone as the scope grows.
  · alba picked out (filled), one species deep inside genus Nymphaea, family
    Nymphaeaceae.

Reads:  data/nodes.parquet + data/plants/nymphaea_alba.json
Writes: flora-atlas/plates/plate_6.png

Usage (from repo root): python flora-atlas/scripts/plate_6.py
"""

import json
from pathlib import Path

import circlify
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
from matplotlib.patches import Circle

RECORD_JSON = Path("data/plants/nymphaea_alba.json")
NODES       = Path("data/nodes.parquet")
OUT         = Path("flora-atlas/plates/plate_6.png")

DPI = 150
W_PX, H_PX = 4961, 3508
FIGSIZE = (W_PX / DPI, H_PX / DPI)

BLACK = "#000000"
GREY  = "#999999"

FOCAL_RANK = "order"    # plate 5 packs the family; plate 6 packs the order


def build_tree(focal_id, rank, n_leaves, children_map):
    """Nested circlify input from the focal node down to species leaves.
    Only id + datum are passed to the packer; rank/label are looked up by id."""
    def build(tid):
        node = {"id": tid, "datum": max(int(n_leaves[tid]), 1)}
        if rank[tid] == "species":
            return node
        kids = [build(k) for k in children_map.get(tid, [])]
        if kids:
            node["children"] = kids
        return node
    return build(focal_id)


def draw(circles, alba_id, title, subject, rank, label):
    fig = plt.figure(figsize=FIGSIZE, dpi=DPI)
    ax = fig.add_axes([0, 0, 1, 1]); ax.set_xlim(0, 1); ax.set_ylim(0, 1); ax.axis("off")
    ax.text(0.045, 0.95, title, fontsize=24, color=BLACK, va="center")

    # recentre the packing on the field and size the view to its bounding box
    xs = [c.x for c in circles]; ys = [c.y for c in circles]; rs = [c.r for c in circles]
    cx = (max(x + r for x, r in zip(xs, rs)) + min(x - r for x, r in zip(xs, rs))) / 2
    cy = (max(y + r for y, r in zip(ys, rs)) + min(y - r for y, r in zip(ys, rs))) / 2
    extent = max(max(abs(x - cx) + r, abs(y - cy) + r) for x, y, r in zip(xs, ys, rs))

    fh = 0.82
    fw = fh * (H_PX / W_PX)
    field = fig.add_axes([0.5 - fw / 2, 0.06, fw, fh])
    lim = extent * 1.18
    field.set_xlim(-lim, lim); field.set_ylim(-lim, lim)
    field.set_aspect("equal"); field.axis("off")

    alba_c = None
    for c in circles:
        x, y = c.x - cx, c.y - cy
        if c.ex["id"] == alba_id:
            alba_c = (x, y, c.r)
            field.add_patch(Circle((x, y), c.r, facecolor=BLACK, edgecolor="none",
                                    zorder=5))
            continue
        lw = 1.3 if c.level == 1 else (0.8 if c.level == 2 else 0.4)
        field.add_patch(Circle((x, y), c.r, facecolor="none", edgecolor=GREY,
                               linewidth=lw, zorder=c.level))
        # name the containers (genera / families), not the species mass;
        # outermost container labelled above its circle, inner ones inside, so
        # a single dominant child never overprints its parent's name
        if rank[c.ex["id"]] != "species" and c.r > 0.06:
            fs = float(np.clip(10 + (c.r - 0.06) / (extent - 0.06) * 16, 10, 26))
            ly, va = (y + c.r + 0.02, "bottom") if c.level == 1 else (y + c.r * 0.5, "center")
            field.text(x, ly, label[c.ex["id"]], ha="center", va=va,
                       fontsize=fs, color=BLACK, zorder=6)

    # alba's callout — a thin radial leader to a label in the margin
    if alba_c is not None:
        ax_, ay_, _ = alba_c
        d = np.array([ax_, ay_]); d = d / (np.linalg.norm(d) or 1.0)
        ha = "left" if d[0] >= 0 else "right"
        field.plot([ax_, lim * 0.9 * d[0]], [ay_, lim * 0.9 * d[1]], color=BLACK,
                   lw=0.9, zorder=6, clip_on=False)
        field.text(lim * 0.92 * d[0], lim * 0.92 * d[1], subject, ha=ha, va="center",
                   fontsize=17, color=BLACK, weight="bold", zorder=6, clip_on=False)

    OUT.parent.mkdir(exist_ok=True)
    fig.savefig(OUT, dpi=DPI, facecolor="white")
    print(f"Saved → {OUT}  ({W_PX}×{H_PX} px @ {DPI} DPI)")
    plt.close(fig)


def main() -> None:
    data = json.loads(RECORD_JSON.read_text(encoding="utf-8"))
    alba_id  = data["record"]["taxonID"]
    focal    = next(n for n in data["lineage"] if n["rank"] == FOCAL_RANK)

    nodes = pd.read_parquet(NODES)
    rank     = nodes.set_index("taxonID")["rank"].to_dict()
    label    = nodes.set_index("taxonID")["label"].to_dict()
    n_leaves = nodes.set_index("taxonID")["n_leaves"].to_dict()
    children_map = nodes.groupby("parent")["taxonID"].apply(list).to_dict()

    root = build_tree(focal["taxonID"], rank, n_leaves, children_map)
    packed = circlify.circlify(root["children"], show_enclosure=False)

    n_species  = sum(1 for c in packed if rank[c.ex["id"]] == "species")
    n_families = len(root["children"])
    title = (f"{focal['label'].upper()} — {n_species} SPECIES IN {n_families} "
             f"FAMILIES, AREA ∝ NAMES CONTAINED")
    draw(packed, alba_id, title, "you are here · Nymphaea alba", rank, label)


if __name__ == "__main__":
    main()
