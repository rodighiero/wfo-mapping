"""
scripts/plate_7.py — Plate 7: the whole backbone as a tree, to family.

Transformed to share the radial-tree language of plates 8–9 (was a
circle-packing "map"; that version is recoverable in git at 5b538d6). Where
plate 9 trees the entire kingdom all the way to species — and blurs — this
plate prunes the same tree at the family level: 163 orders and 738 families,
nothing below. The result is the readable skeleton of the whole kingdom, the
descent that plate 7's old map deliberately hid, now shown.

Information design only, flat black on white (family twigs in grey, the
order-and-above skeleton in black is a leaf/internal distinction, not
decoration): no palette, no serif type, no engraving, no decorative prose.

  · every order and family as one radial tree pruned at family — families take
    successive angular slots (each order a contiguous wedge), internal nodes the
    midpoint of their children; RADIUS ∝ taxonomic depth.
  · the largest orders named around the rim.
  · alba's family, Nymphaeaceae, marked "you are here" — the one plant, findable
    to its family; the species mass below is pruned away.

Reads:  data/nodes.parquet + data/plants/nymphaea_alba.json
Writes: flora-atlas/output/plate_7.png

Usage (from repo root): python flora-atlas/scripts/plate_7.py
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
OUT         = Path("flora-atlas/output/plate_7.png")

DPI = 150
W_PX, H_PX = 4961, 3508
FIGSIZE = (W_PX / DPI, H_PX / DPI)

BLACK = "#000000"
GREY  = "#999999"

# ranks kept: the spine from kingdom down to family (families are the leaves)
KEEP_RANKS = {"kingdom", "subkingdom", "phylum", "class", "subclass",
              "superorder", "order", "suborder", "family"}
R_IN, R_OUT = 0.15, 1.0
N_ORDER_LABELS = 16
ROT_TARGET = -0.10 * np.pi   # spin so alba's family points into the right margin


def build_layout(nodes: pd.DataFrame):
    """Radial layout of the pruned backbone. Leaves (families) take successive
    angular slots by a depth-first walk (each clade a contiguous wedge); internal
    nodes take the midpoint of their children. Radius is taxonomic depth."""
    tid    = nodes["taxonID"].to_numpy()
    parent = nodes["parent"].to_numpy()
    depth  = nodes["depth"].to_numpy().astype(float)
    idx    = {t: i for i, t in enumerate(tid)}

    children = collections.defaultdict(list)
    for i, p in enumerate(parent):
        if p in idx:
            children[idx[p]].append(i)
    root_i = int(np.where([p not in idx for p in parent])[0][0])

    N = len(tid)
    angle = np.full(N, np.nan)
    stack, post = [(root_i, False)], []
    while stack:
        node, processed = stack.pop()
        if processed:
            post.append(node); continue
        stack.append((node, True))
        for c in reversed(children[node]):
            stack.append((c, False))

    leaf_counter = 0
    for node in post:
        ch = children[node]
        if not ch:
            angle[node] = leaf_counter; leaf_counter += 1
        else:
            angle[node] = 0.5 * (angle[ch[0]] + angle[ch[-1]])

    theta = angle / leaf_counter * 2 * np.pi
    r = R_IN + (R_OUT - R_IN) * (depth / depth.max())
    is_leaf = np.array([len(children[i]) == 0 for i in range(N)])
    pj = np.array([idx[p] if p in idx else -1 for p in parent])
    return dict(idx=idx, children=children, theta=theta, r=r,
                is_leaf=is_leaf, pj=pj, N=N)


def main() -> None:
    fam_id = next(n for n in json.loads(RECORD_JSON.read_text())["lineage"]
                  if n["rank"] == "family")["taxonID"]

    full = pd.read_parquet(NODES)
    nodes = full[full["rank"].isin(KEEP_RANKS)].reset_index(drop=True)

    lay = build_layout(nodes)
    r, is_leaf, pj, children = lay["r"], lay["is_leaf"], lay["pj"], lay["children"]
    ai = lay["idx"][fam_id]
    theta = (lay["theta"] + (ROT_TARGET - lay["theta"][ai])) % (2 * np.pi)
    x, y = r * np.cos(theta), r * np.sin(theta)

    # segments split by weight: family twigs are the pale haze, the order-and-above
    # skeleton (spokes + arcs) is drawn in ink over the top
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
    n_orders = int((nodes["rank"] == "order").sum())
    n_families = int((nodes["rank"] == "family").sum())
    ax.text(0.045, 0.95, f"PLANTAE — {n_orders} ORDERS, {n_families} FAMILIES, "
                         f"RADIAL TREE TO FAMILY, RADIUS ∝ DEPTH", fontsize=24,
            color=BLACK, va="center")

    fh = 0.860
    fw = fh * (H_PX / W_PX)
    field = fig.add_axes([0.5 - fw / 2, 0.045, fw, fh])
    lim = 1.22
    field.set_xlim(-lim, lim); field.set_ylim(-lim, lim)
    field.set_aspect("equal"); field.axis("off")

    field.add_collection(LineCollection(haze_segs, colors=GREY, linewidths=0.45,
                                        antialiased=True, zorder=1))
    field.add_collection(LineCollection(ink_segs, colors=BLACK, linewidths=0.6,
                                        antialiased=True, zorder=2))

    # name the largest orders around the rim, angular-separation filtered
    orders = nodes[nodes["rank"] == "order"].copy()
    orders["_i"] = orders["taxonID"].map(lay["idx"])
    orders = orders.sort_values("n_leaves", ascending=False)
    MIN_SEP, placed = 0.11, []
    for _, row in orders.iterrows():
        if len(placed) >= N_ORDER_LABELS:
            break
        a = theta[int(row["_i"])] % (2 * np.pi)
        if any(abs((a - b + np.pi) % (2 * np.pi) - np.pi) < MIN_SEP for b in placed):
            continue
        placed.append(a)
        ha = "left" if np.cos(a) >= 0 else "right"
        field.plot([1.02 * np.cos(a), 1.05 * np.cos(a)],
                   [1.02 * np.sin(a), 1.05 * np.sin(a)], color=GREY, lw=0.6, zorder=3)
        field.text(1.075 * np.cos(a), 1.075 * np.sin(a), row["label"], ha=ha,
                   va="center", fontsize=12.5, color=BLACK, zorder=4, clip_on=False)

    # alba's family — Hillis's "you are here", tying plate 7 to plates 1 and 9
    a = theta[ai]
    ha = "left" if np.cos(a) >= 0 else "right"
    field.plot([r[ai] * np.cos(a), 1.18 * np.cos(a)],
               [r[ai] * np.sin(a), 1.18 * np.sin(a)], color=BLACK, lw=0.9, zorder=5,
               clip_on=False)
    field.add_patch(plt.Circle((x[ai], y[ai]), 0.012, color=BLACK, zorder=6))
    field.text(1.20 * np.cos(a), 1.20 * np.sin(a),
               "you are here · Nymphaea alba (in Nymphaeaceae)", ha=ha, va="center",
               fontsize=15, color=BLACK, weight="bold", zorder=6, clip_on=False)

    OUT.parent.mkdir(exist_ok=True)
    fig.savefig(OUT, dpi=DPI, facecolor="white")
    print(f"Saved → {OUT}  ({W_PX}×{H_PX} px @ {DPI} DPI)")
    plt.close(fig)


if __name__ == "__main__":
    main()
