"""
scripts/plate_8.py — Plate 8: the tree, one clade.

The tree as a language (after Darwin), run on a single large clade rather than
the whole backbone — so that descent and branching are actually legible, which
plate 9's total blur forbids. The clade is the largest order in the backbone,
Asterales (43,536 tips), re-rooted to fill the circle: an order is ~10× sparser
than the whole kingdom, so its branches read where plate 9's cannot.

Information design only, flat black on white (leaf-haze in grey, internal
skeleton in black is a leaf/internal distinction, not decoration): no palette,
no serif type, no engraving, no decorative prose. What is shown:

  · one order as a radial tree — leaves take successive angular slots (each
    clade a contiguous wedge), internal nodes the midpoint of their children;
    RADIUS ∝ depth within the clade.
  · the largest families named around the rim.

The one plant of the series, Nymphaea alba, is NOT in this clade — it sits in
Nymphaeales, an order away. Its absence is the point: a tree shows descent and
forbids lateral affinity, so the flower we followed cannot appear beside its
ecological or morphological look-alikes here. That contrast is carried in prose.

Reads:  data/nodes.parquet
Writes: flora-atlas/output/plate_8.png

Usage (from repo root): python flora-atlas/scripts/plate_8.py
"""

import collections
from pathlib import Path

import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
from matplotlib.collections import LineCollection

NODES = Path("data/nodes.parquet")
OUT   = Path("flora-atlas/output/plate_8.png")

DPI = 150
W_PX, H_PX = 4961, 3508
FIGSIZE = (W_PX / DPI, H_PX / DPI)

BLACK = "#000000"
GREY  = "#999999"

CLADE_RANK = "order"        # the single clade drawn is the largest order
R_IN, R_OUT = 0.17, 1.0     # hollow hub → outer rim
N_FAMILY_LABELS = 12        # largest families named around the ring


def subtree_ids(nodes, root_id):
    """All taxonIDs in the clade rooted at root_id (inclusive)."""
    kids = nodes.groupby("parent")["taxonID"].apply(list).to_dict()
    keep, dq = {root_id}, collections.deque([root_id])
    while dq:
        for c in kids.get(dq.popleft(), []):
            keep.add(c); dq.append(c)
    return keep


def build_layout(sub, root_id):
    """Radial layout of one clade, re-rooted. Depth is measured from the clade
    root (radius spans the clade, not the whole backbone); angle by a depth-first
    leaf walk so every sub-clade stays a contiguous wedge."""
    tid    = sub["taxonID"].to_numpy()
    parent = sub["parent"].to_numpy()
    idx    = {t: i for i, t in enumerate(tid)}

    children = collections.defaultdict(list)
    for i, p in enumerate(parent):
        if p in idx:
            children[idx[p]].append(i)
    root_i = idx[root_id]
    N = len(tid)

    depth = np.zeros(N)
    dq = collections.deque([root_i])
    while dq:
        u = dq.popleft()
        for c in children[u]:
            depth[c] = depth[u] + 1
            dq.append(c)

    stack, post = [(root_i, False)], []
    while stack:
        node, processed = stack.pop()
        if processed:
            post.append(node); continue
        stack.append((node, True))
        for c in reversed(children[node]):
            stack.append((c, False))

    angle = np.full(N, np.nan)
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
    nodes = pd.read_parquet(NODES)
    orders = nodes[nodes["rank"] == CLADE_RANK]
    root = orders.sort_values("n_leaves", ascending=False).iloc[0]
    root_id, root_label = root["taxonID"], root["label"]

    sub = nodes[nodes["taxonID"].isin(subtree_ids(nodes, root_id))].copy()
    lay = build_layout(sub, root_id)
    r, is_leaf, pj, children = lay["r"], lay["is_leaf"], lay["pj"], lay["children"]
    theta = lay["theta"]
    x, y = r * np.cos(theta), r * np.sin(theta)

    # segments, split by weight: leaf twigs form the pale rim-haze, the internal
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
    L = 0.045
    n_tips = int(is_leaf.sum())
    ax.text(L, 0.95, f"{root_label.upper()} — {n_tips:,} TIPS, ONE CLADE AS A "
                     f"TREE, RADIUS ∝ DEPTH", fontsize=24, color=BLACK, va="center")

    fh = 0.860
    fw = fh * (H_PX / W_PX)
    field = fig.add_axes([0.5 - fw / 2, 0.045, fw, fh])
    lim = 1.20
    field.set_xlim(-lim, lim); field.set_ylim(-lim, lim)
    field.set_aspect("equal"); field.axis("off")

    field.add_collection(LineCollection(haze_segs, colors=GREY, linewidths=0.18,
                                        antialiased=True, zorder=1))
    field.add_collection(LineCollection(ink_segs, colors=BLACK, linewidths=0.22,
                                        antialiased=True, zorder=2))

    # name the largest families around the rim (as plate 9 named orders) — but
    # Asteraceae swallows most of the wheel, so the other families crowd into a
    # sliver; place a label only where it clears every label already placed
    fams = sub[sub["rank"] == "family"].copy()
    fams["_i"] = fams["taxonID"].map(lay["idx"])
    fams = fams.sort_values("n_leaves", ascending=False)
    MIN_SEP, placed = 0.13, []
    for _, row in fams.iterrows():
        if len(placed) >= N_FAMILY_LABELS:
            break
        a = theta[int(row["_i"])] % (2 * np.pi)
        if any(abs((a - b + np.pi) % (2 * np.pi) - np.pi) < MIN_SEP for b in placed):
            continue
        placed.append(a)
        ha = "left" if np.cos(a) >= 0 else "right"
        field.plot([1.02 * np.cos(a), 1.05 * np.cos(a)],
                   [1.02 * np.sin(a), 1.05 * np.sin(a)], color=GREY, lw=0.6, zorder=3)
        field.text(1.075 * np.cos(a), 1.075 * np.sin(a), row["label"], ha=ha,
                   va="center", fontsize=13, color=BLACK, zorder=4, clip_on=False)

    OUT.parent.mkdir(exist_ok=True)
    fig.savefig(OUT, dpi=DPI, facecolor="white")
    print(f"Saved → {OUT}  ({W_PX}×{H_PX} px @ {DPI} DPI)")
    plt.close(fig)


if __name__ == "__main__":
    main()
