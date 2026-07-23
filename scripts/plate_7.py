"""
scripts/plate_7.py — Plate 7: the map.

The map as a language (after Giseke's Tabula, 1792), run at the scale of the
whole backbone: every order of plants drawn as a territory, each holding its
families. It is the totality Group 2 was straining toward — the same containment
/ circle-packing, now the entire kingdom — and it is truncated on purpose. The
packing stops above the species: you see neighbourhood and abundance (which
order is vast, which a speck; which sit side by side), but the descent that a
tree would show — who came from whom — is gone. That erasure is the map's cost.

Information design only, flat black on white: no palette, no serif type, no
engraving, no decorative prose. What is shown:

  · every order as a circle, each holding its families; AREA ∝ n_leaves (the
    terminal names it contains). Species and the rank ladder above order are
    hidden — the truncation that makes it a map.
  · the largest orders named; the family mass left unlabelled.
  · alba's family, Nymphaeaceae, picked out (filled) with a "you are here"
    leader — the one plant, now findable only down to its family.

Reads:  data/nodes.parquet + data/plants/nymphaea_alba.json
Writes: plates/plate_7.png

Usage (from project root): python scripts/plate_7.py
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
OUT         = Path("plates/plate_7.png")

DPI = 150
W_PX, H_PX = 4961, 3508
FIGSIZE = (W_PX / DPI, H_PX / DPI)

BLACK = "#000000"
GREY  = "#999999"

# ranks descended through; the first rank at or below family becomes a leaf, so
# the packing bottoms out at families and the species mass stays hidden
ABOVE_FAMILY = {"kingdom", "subkingdom", "phylum", "class", "subclass",
                "superorder", "order", "suborder"}
N_ORDER_LABELS = 16


def build_forest(order_ids, rank, n_leaves, children_map):
    """One nested circlify tree per order, truncated at the family level."""
    def build(tid):
        node = {"id": tid, "datum": max(int(n_leaves[tid]), 1)}
        if rank[tid] in ABOVE_FAMILY:
            kids = [build(k) for k in children_map.get(tid, [])]
            if kids:
                node["children"] = kids
        return node
    return [build(o) for o in order_ids]


def main() -> None:
    data = json.loads(RECORD_JSON.read_text(encoding="utf-8"))
    fam_id = next(n for n in data["lineage"] if n["rank"] == "family")["taxonID"]

    nodes = pd.read_parquet(NODES)
    rank     = nodes.set_index("taxonID")["rank"].to_dict()
    label    = nodes.set_index("taxonID")["label"].to_dict()
    n_leaves = nodes.set_index("taxonID")["n_leaves"].to_dict()
    children_map = nodes.groupby("parent")["taxonID"].apply(list).to_dict()

    orders = (nodes[nodes["rank"] == "order"]
              .sort_values("n_leaves", ascending=False)["taxonID"].tolist())
    forest = build_forest(orders, rank, n_leaves, children_map)
    packed = circlify.circlify(forest, show_enclosure=False)

    # recentre on the field, size the view to the bounding box
    xs = [c.x for c in packed]; ys = [c.y for c in packed]; rs = [c.r for c in packed]
    cx = (max(x + r for x, r in zip(xs, rs)) + min(x - r for x, r in zip(xs, rs))) / 2
    cy = (max(y + r for y, r in zip(ys, rs)) + min(y - r for y, r in zip(ys, rs))) / 2
    extent = max(max(abs(x - cx) + r, abs(y - cy) + r) for x, y, r in zip(xs, ys, rs))

    fig = plt.figure(figsize=FIGSIZE, dpi=DPI)
    ax = fig.add_axes([0, 0, 1, 1]); ax.set_xlim(0, 1); ax.set_ylim(0, 1); ax.axis("off")
    n_orders = len(orders)
    n_families = sum(1 for c in packed if rank[c.ex["id"]] == "family")
    ax.text(0.045, 0.95, f"PLANTAE — {n_orders} ORDERS, {n_families:,} FAMILIES, "
                         f"AREA ∝ NAMES CONTAINED", fontsize=24, color=BLACK, va="center")

    fh = 0.86
    fw = fh * (H_PX / W_PX)
    field = fig.add_axes([0.5 - fw / 2, 0.045, fw, fh])
    lim = extent * 1.14
    field.set_xlim(-lim, lim); field.set_ylim(-lim, lim)
    field.set_aspect("equal"); field.axis("off")

    order_circles, alba_c = [], None
    for c in packed:
        x, y = c.x - cx, c.y - cy
        rk = rank[c.ex["id"]]
        if c.ex["id"] == fam_id:
            alba_c = (x, y, c.r)
            field.add_patch(Circle((x, y), max(c.r, extent * 0.006), facecolor=BLACK,
                                    edgecolor="none", zorder=5))
            continue
        lw = 1.0 if c.level == 1 else 0.35
        field.add_patch(Circle((x, y), c.r, facecolor="none", edgecolor=GREY,
                               linewidth=lw, zorder=c.level))
        if rk == "order":
            order_circles.append((c.r, x, y, label[c.ex["id"]]))

    # name only the largest orders (the readable territories)
    for r, x, y, lab in sorted(order_circles, reverse=True)[:N_ORDER_LABELS]:
        fs = float(np.clip(10 + (r / extent) * 26, 10, 24))
        field.text(x, y + r + extent * 0.012, lab, ha="center", va="bottom",
                   fontsize=fs, color=BLACK, zorder=6)

    # alba's family — a "you are here" leader to the margin
    if alba_c is not None:
        ax_, ay_, _ = alba_c
        d = np.array([ax_, ay_]); d = d / (np.linalg.norm(d) or 1.0)
        ha = "left" if d[0] >= 0 else "right"
        field.plot([ax_, lim * 0.92 * d[0]], [ay_, lim * 0.92 * d[1]], color=BLACK,
                   lw=0.9, zorder=6, clip_on=False)
        field.text(lim * 0.94 * d[0], lim * 0.94 * d[1],
                   "you are here · Nymphaea alba (in Nymphaeaceae)", ha=ha,
                   va="center", fontsize=16, color=BLACK, weight="bold", zorder=6,
                   clip_on=False)

    OUT.parent.mkdir(exist_ok=True)
    fig.savefig(OUT, dpi=DPI, facecolor="white")
    print(f"Saved → {OUT}  ({W_PX}×{H_PX} px @ {DPI} DPI)")
    plt.close(fig)


if __name__ == "__main__":
    main()
