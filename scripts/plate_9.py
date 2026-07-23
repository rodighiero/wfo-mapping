"""
scripts/plate_9.py — Plate 9: the tree of the whole kingdom.

The whole backbone as one radial tree — information design only, flat black on
white (leaf-haze in grey, skeleton in black is a leaf/internal distinction, not
decoration): no palette, no serif type, no engraving, no decorative header/
subtitle/rule/reading-note/provenance prose. What is shown:

  · every accepted plant name as one radial tree — leaves take successive
    angular slots (each clade a contiguous wedge), internal nodes the midpoint
    of their children; RADIUS ∝ taxonomic depth.
  · the largest orders named around the rim.
  · "you are here" → Nymphaea alba, seated in the mass.

Reads:  data/nodes.parquet + data/plants/nymphaea_alba.json
Writes: flora-atlas/plates/plate_9.png

Usage (from repo root): python flora-atlas/scripts/plate_9.py
"""

import json
import collections
from pathlib import Path

import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
from matplotlib.collections import LineCollection

RECORD_JSON = Path("data/plants/nymphaea_alba.json")
NODES       = Path("data/nodes.parquet")
OUT         = Path("flora-atlas/plates/plate_9.png")

DPI = 150
W_PX, H_PX = 4961, 3508
FIGSIZE = (W_PX / DPI, H_PX / DPI)

BLACK = "#000000"
GREY  = "#999999"

R_IN, R_OUT = 0.17, 1.0
N_ORDER_LABELS = 11
ROT_TARGET = -0.10 * np.pi


def build_layout(nodes: pd.DataFrame):
    tid    = nodes["taxonID"].to_numpy()
    parent = nodes["parent"].to_numpy()
    depth  = nodes["depth"].to_numpy().astype(float)
    idx    = {t: i for i, t in enumerate(tid)}

    children = collections.defaultdict(list)
    for i, p in enumerate(parent):
        if pd.notna(p):
            children[idx[p]].append(i)
    root_i = int(np.where(pd.isna(parent))[0][0])

    N = len(tid)
    angle = np.full(N, np.nan)
    stack, post = [(root_i, False)], []
    while stack:
        node, processed = stack.pop()
        if processed:
            post.append(node)
            continue
        stack.append((node, True))
        for c in reversed(children[node]):
            stack.append((c, False))

    leaf_counter = 0
    for node in post:
        ch = children[node]
        if not ch:
            angle[node] = leaf_counter
            leaf_counter += 1
        else:
            angle[node] = 0.5 * (angle[ch[0]] + angle[ch[-1]])

    theta = angle / leaf_counter * 2 * np.pi
    r = R_IN + (R_OUT - R_IN) * (depth / depth.max())
    is_leaf = np.array([len(children[i]) == 0 for i in range(N)])
    pj = np.array([idx[p] if pd.notna(p) else -1 for p in parent])
    return dict(idx=idx, children=children, theta=theta, r=r,
                is_leaf=is_leaf, pj=pj, N=N)


def main() -> None:
    nodes = pd.read_parquet(NODES)
    alba_id = json.loads(RECORD_JSON.read_text(encoding="utf-8"))["record"]["taxonID"]

    lay = build_layout(nodes)
    r, is_leaf, pj, children = (
        lay["r"], lay["is_leaf"], lay["pj"], lay["children"])
    ai = lay["idx"][alba_id]
    theta = (lay["theta"] + (ROT_TARGET - lay["theta"][ai])) % (2 * np.pi)
    x, y = r * np.cos(theta), r * np.sin(theta)

    haze_segs, ink_segs = [], []
    for i in range(lay["N"]):
        p = pj[i]
        if p < 0:
            continue
        seg = [(r[p] * np.cos(theta[i]), r[p] * np.sin(theta[i])), (x[i], y[i])]
        (haze_segs if is_leaf[i] else ink_segs).append(seg)
    for node in range(lay["N"]):
        ch = children[node]
        if len(ch) < 2:
            continue
        a = theta[np.array(ch)]
        a0, a1 = a.min(), a.max()
        steps = max(2, int((a1 - a0) / (2 * np.pi) * 3000))
        aa = np.linspace(a0, a1, steps)
        pts = np.column_stack([r[node] * np.cos(aa), r[node] * np.sin(aa)])
        ink_segs.extend(list(zip(pts[:-1], pts[1:])))

    fig = plt.figure(figsize=FIGSIZE, dpi=DPI)
    ax = fig.add_axes([0, 0, 1, 1]); ax.set_xlim(0, 1); ax.set_ylim(0, 1); ax.axis("off")
    L = 0.045
    n_tips = int(is_leaf.sum())
    ax.text(L, 0.95, f"PLANTAE — {n_tips:,} TIPS, RADIAL TREE, RADIUS ∝ DEPTH",
            fontsize=24, color=BLACK, va="center")

    fh = 0.860
    fw = fh * (H_PX / W_PX)
    fl, fb = 0.5 - fw / 2, 0.045
    field = fig.add_axes([fl, fb, fw, fh])
    lim = 1.20
    field.set_xlim(-lim, lim); field.set_ylim(-lim, lim)
    field.set_aspect("equal"); field.axis("off")

    field.add_collection(LineCollection(haze_segs, colors=GREY, linewidths=0.10,
                                        antialiased=True, zorder=1))
    field.add_collection(LineCollection(ink_segs, colors=BLACK, linewidths=0.11,
                                        antialiased=True, zorder=2))

    orders = nodes[nodes["rank"] == "order"].copy()
    orders["_i"] = orders["taxonID"].map(lay["idx"])
    orders = orders.sort_values("n_leaves", ascending=False).head(N_ORDER_LABELS)
    for _, row in orders.iterrows():
        a = theta[int(row["_i"])]
        ha = "left" if np.cos(a) >= 0 else "right"
        r0, r1 = 1.02, 1.05
        field.plot([r0 * np.cos(a), r1 * np.cos(a)],
                   [r0 * np.sin(a), r1 * np.sin(a)], color=GREY, lw=0.6, zorder=3)
        field.text(1.075 * np.cos(a), 1.075 * np.sin(a), f"{row['label']}",
                   ha=ha, va="center", fontsize=17, color=BLACK, zorder=4,
                   clip_on=False)

    a = theta[ai]
    ha = "left" if np.cos(a) >= 0 else "right"
    field.plot([r[ai] * np.cos(a), 1.16 * np.cos(a)],
               [r[ai] * np.sin(a), 1.16 * np.sin(a)], color=BLACK, lw=0.9, zorder=5,
               clip_on=False)
    field.add_patch(plt.Circle((x[ai], y[ai]), 0.012, color=BLACK, zorder=6))
    field.text(1.19 * np.cos(a), 1.19 * np.sin(a), "you are here · Nymphaea alba",
               ha=ha, va="center", fontsize=18, color=BLACK, weight="bold",
               zorder=6, clip_on=False)

    OUT.parent.mkdir(exist_ok=True)
    fig.savefig(OUT, dpi=DPI, facecolor="white")
    print(f"Saved → {OUT}  ({W_PX}×{H_PX} px @ {DPI} DPI)")
    plt.close(fig)


if __name__ == "__main__":
    main()
