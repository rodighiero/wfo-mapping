"""
data/landscape_umap.py — Lay the species out on a sphere with UMAP, from their
taxonomy alone, for the landscape page (which projects the sphere, as a map).

The dimensions are the main ranks above the species: phylum, class, order,
family, genus. Each species has a taxon at each (its nearest ancestor at that
rank or above, when it has none there), and two species are as far apart as
the ranks they differ at: congeners 1, confamilial species of other genera 2,
and so on, 6 across phyla. Such a distance ties every congener with every
other, and a plain nearest-neighbour search would see only congeners, each
genus an island. So each species' neighbours are drawn at every scale
(NEIGHBOURS): some congeners, a few species of other genera of its family,
fewer of other families of its order, and so on up to one anywhere, at
random among the ties, so that the plane keeps genera, families and orders
together and the whole connected. A rank with too few to draw from passes its
share on up.

UMAP lays them out on a sphere in three dimensions, each species a direction
from the centre, two species as far apart as the angle between them
(sphere_angle): the sphere with no coordinates, so no poles. (umap-learn's
own spherical output, "haversine", optimises latitude and longitude, and
piles species up at the poles, six times as dense beyond ±80°, its gradient
along the parallels vanishing there; --haversine lays them out so, to
compare.) Each species is put back on the sphere after every epoch (see
on_the_sphere), as a surface force would. It starts from the species along a
Hilbert curve in the dendrogram's order wrapped round it (see hilbert_start),
which already puts every clade in a region of its own, rather than from a
spectral layout, slow on a graph this size and lost on its few disconnected
species.

Reads:  data/tree_dataset.parquet   (from data/tree_build.py)
Writes: data/web_landscape.bin      float32 longitude, latitude per species,
                                     in radians, in row order (the rows whose
                                     rank is species)
        data/web_landscape-haversine.bin   the same, with --haversine

Usage: uv run data/landscape_umap.py [--haversine]     (~6 min)
"""

from pathlib import Path
import os
import sys

import numba
import numpy as np
import pandas as pd
import umap
import umap.layouts
import umap.umap_

HERE = Path(__file__).parent
DATASET = HERE / "tree_dataset.parquet"
THREE_D = "--haversine" not in sys.argv[1:]
OUT = HERE / ("web_landscape.bin" if THREE_D else "web_landscape-haversine.bin")

RANKS = ["phylum", "class", "order", "family", "genus"]     # coarse → fine
# neighbours drawn per species within each scale, finest first: same genus,
# same family (another genus), same order, same class, same phylum, anywhere
NEIGHBOURS = [8, 3, 2, 1, 1, 1]
# how close UMAP lets species pack: 0, the tightest clusters (tried against
# 0.1 and 0.5, a sparser neighbourhood graph or a richer one, and three times
# the repulsion, it drew the territories clearest)
MIN_DIST = 0.0
SEED = 0


def ancestors_at(nodes: pd.DataFrame, rank: str) -> np.ndarray:
    """Each row's nearest ancestor (itself included) at `rank` or above, as a row."""
    level = nodes["level"].to_numpy()
    target = level[nodes.index[nodes["rank"] == rank]].min()
    row = {tid: i for i, tid in enumerate(nodes["taxonID"])}
    parent = nodes["parent"].map(row).fillna(-1).to_numpy("int64")
    out = np.arange(len(nodes))
    # rows are in tree order, parents first: one pass suffices
    for i in range(len(nodes)):
        if level[i] > target and parent[i] >= 0:
            out[i] = out[parent[i]] if level[parent[i]] > target else parent[i]
    return out


def hilbert_start(nodes: pd.DataFrame, species: np.ndarray, order: int = 10) -> np.ndarray:
    """The species' places along a Hilbert curve filling a square of 2^order
    a side, in the order the dendrogram draws them (ladderOrder in
    dendrogram/tree.js: depth-first, each node's children largest first by
    n_leaves, equal ones in row order), spread evenly along it, the square
    wrapped round the sphere: x as the longitude, y as the polar angle, clear
    of the poles; as UMAP's haversine output takes them (polar angle,
    longitude), in radians."""
    row = {tid: i for i, tid in enumerate(nodes["taxonID"])}
    parent = nodes["parent"].map(row).fillna(-1).to_numpy("int64")
    n_leaves = nodes["n_leaves"].to_numpy()
    kids = [[] for _ in range(len(nodes))]
    for i in range(1, len(nodes)):
        kids[parent[i]].append(i)
    ladder, stack = [], [0]
    while stack:
        x = stack.pop()
        ladder.append(x)
        stack.extend(sorted(kids[x], key=lambda c: (-n_leaves[c], c))[::-1])
    place = np.empty(len(nodes), dtype=np.int64)
    place[np.array(ladder)] = np.arange(len(ladder))
    rank = np.argsort(np.argsort(place[species]))             # each species' place among the species
    side = 1 << order
    t = (rank * side * side) // len(species)
    x = np.zeros_like(t); y = np.zeros_like(t)
    s = 1
    while s < side:
        rx = 1 & (t // 2); ry = 1 & (t ^ rx)
        flip = (ry == 0) & (rx == 1)
        x = np.where(flip, s - 1 - x, x); y = np.where(flip, s - 1 - y, y)
        swap = ry == 0
        x, y = np.where(swap, y, x), np.where(swap, x, y)
        x += s * rx; y += s * ry
        t //= 4; s *= 2
    u, v = (x + 0.5) / side, (y + 0.5) / side
    return np.stack([0.15 * np.pi + v * 0.7 * np.pi, (u - 0.5) * 2 * np.pi], axis=1).astype(np.float32)


@numba.njit(fastmath=True)
def sphere_angle(x, y):
    """The angle between two points' directions from the centre, and its
    gradient in x: along the sphere, away from y (none towards the centre)."""
    nx = np.sqrt(x[0] * x[0] + x[1] * x[1] + x[2] * x[2])
    ny = np.sqrt(y[0] * y[0] + y[1] * y[1] + y[2] * y[2])
    c = (x[0] * y[0] + x[1] * y[1] + x[2] * y[2]) / (nx * ny)
    c = min(1.0, max(-1.0, c))
    grad = np.zeros(3)
    w0, w1, w2 = y[0] / ny - c * x[0] / nx, y[1] / ny - c * x[1] / nx, y[2] / ny - c * x[2] / nx
    wn = np.sqrt(w0 * w0 + w1 * w1 + w2 * w2)
    if wn > 1e-12:
        grad[0], grad[1], grad[2] = -w0 / (wn * nx), -w1 / (wn * nx), -w2 / (wn * nx)
    return np.arccos(c), grad


def on_the_sphere(start: np.ndarray) -> None:
    """Have umap-learn's optimiser start from `start` as it is (unit vectors:
    it would rescale them into a box, off centre, and turn the directions)
    and put each species back on the unit sphere after every epoch."""
    optimize, epochs = umap.umap_.optimize_layout_generic, umap.layouts.tqdm
    held = {}

    def optimize_from_start(head_embedding, *args, **kwargs):
        head_embedding[:] = start
        held["embedding"] = head_embedding
        return optimize(head_embedding, *args, **kwargs)

    def each_epoch(iterable, **kwargs):
        for n in epochs(iterable, **kwargs):
            yield n
            e = held["embedding"]
            e /= np.linalg.norm(e, axis=1, keepdims=True)

    umap.umap_.optimize_layout_generic = optimize_from_start
    umap.layouts.tqdm = each_epoch


def main() -> None:
    nodes = pd.read_parquet(DATASET)
    species = np.flatnonzero(nodes["rank"].to_numpy() == "species")
    n = len(species)
    # codes[k, r]: species k's taxon at RANKS[r]
    codes = np.stack([ancestors_at(nodes, r)[species] for r in RANKS], axis=1)
    rng = np.random.default_rng(SEED)

    # For each scale s (0 the genus, len(RANKS) anywhere): the species sorted by
    # their taxon at that scale, so each taxon is a run, and each species' run.
    picks, need = [], np.zeros(n, dtype=np.int64)
    for s, count in enumerate(NEIGHBOURS):
        need += count
        if s < len(RANKS):
            key = codes[:, len(RANKS) - 1 - s]
            order = np.argsort(key, kind="stable")
            sorted_key = key[order]
            start = np.searchsorted(sorted_key, key, "left")
            end = np.searchsorted(sorted_key, key, "right")
        else:
            order, start, end = np.arange(n), np.zeros(n, dtype=np.int64), np.full(n, n)
        # the taxon's other species, as many as it has, up to what is needed
        # here and what finer scales passed on
        size = end - start - 1
        take = np.minimum(need, size)
        for j in range(int(take.max())):
            who = np.flatnonzero(take > j)
            r = start[who] + rng.integers(0, size[who])
            pick = order[r]
            pick = np.where(pick == who, order[end[who] - 1], pick)   # never itself
            picks.append((who, pick))
        need -= take

    # the neighbours' distances: 1 + the ranks they differ at; each species'
    # list padded with its farthest, then sorted, itself first
    k = sum(NEIGHBOURS)
    idx = np.empty((n, k), dtype=np.int64)
    filled = np.zeros(n, dtype=np.int64)
    for who, pick in picks:
        idx[who, filled[who]] = pick
        filled[who] += 1
    for j in range(k):
        short = filled <= j
        idx[short, j] = idx[short, max(j - 1, 0)] if j else (np.arange(n)[short] + 1) % n
    dist = 1.0 + (codes[idx] != codes[:, None, :]).sum(axis=2)
    order = np.argsort(dist, axis=1, kind="stable")
    idx = np.take_along_axis(idx, order, axis=1)
    dist = np.take_along_axis(dist, order, axis=1)
    idx = np.hstack([np.arange(n)[:, None], idx])
    dist = np.hstack([np.zeros((n, 1)), dist]).astype(np.float32)
    # a neighbour drawn twice (or itself) counts once: the others are missing
    # (-1, at no distance UMAP reaches), else UMAP sums their weights past 1
    # and its layout comes out NaN
    by = np.argsort(idx, axis=1, kind="stable")
    sorted_idx = np.take_along_axis(idx, by, axis=1)
    again = np.zeros_like(idx, dtype=bool)
    np.put_along_axis(again, by[:, 1:], sorted_idx[:, 1:] == sorted_idx[:, :-1], axis=1)
    again[:, 1:] |= idx[:, 1:] == idx[:, :1]
    idx[again] = -1
    dist[again] = np.inf
    print(f"{again.mean():.1%} of the neighbours drawn twice, left out", flush=True)

    print(f"{n:,} species, {k} neighbours each; running UMAP{' in 3D' if THREE_D else ''} …", flush=True)
    start = hilbert_start(nodes, species)
    epochs = int(os.environ.get("EPOCHS", 100))
    if THREE_D:
        # the Hilbert start's (polar angle, longitude) as unit vectors
        theta, phi = start[:, 0].astype(np.float64), start[:, 1].astype(np.float64)
        start = np.stack([np.sin(theta) * np.cos(phi), np.sin(theta) * np.sin(phi), np.cos(theta)], axis=1).astype(np.float32)
        on_the_sphere(start)
        xyz = umap.UMAP(n_neighbors=k + 1, precomputed_knn=(idx, dist), min_dist=MIN_DIST, n_components=3,
                        output_metric=sphere_angle, n_epochs=epochs, init=start,
                        verbose=True).fit_transform(codes.astype(np.float32)).astype(np.float64)
        xyz /= np.linalg.norm(xyz, axis=1, keepdims=True)
        px, py, pz = xyz[:, 0], xyz[:, 1], xyz[:, 2]
    else:
        xy = umap.UMAP(n_neighbors=k + 1, precomputed_knn=(idx, dist), min_dist=MIN_DIST, output_metric="haversine",
                       n_epochs=epochs, init=start, verbose=True).fit_transform(codes.astype(np.float32))
        # UMAP's (polar angle, longitude), unbounded, to a point on the
        # sphere, then to longitude and latitude
        theta, phi = xy[:, 0].astype(np.float64), xy[:, 1].astype(np.float64)
        px, py, pz = np.sin(theta) * np.cos(phi), np.sin(theta) * np.sin(phi), np.cos(theta)
    xy = np.stack([np.arctan2(py, px), np.arcsin(np.clip(pz, -1, 1))], axis=1)
    tmp = OUT.with_name(OUT.name + ".tmp")
    tmp.write_bytes(xy.astype("<f4").tobytes())
    os.replace(tmp, OUT)
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
