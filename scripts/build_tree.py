"""
data/build_tree.py — Turn the WFO classification into the shared taxonomy tree.

Every plate in the series consumes the two files this writes:

    data/nodes.parquet   one row per accepted taxon:
        taxonID, label, rank, level, parent, depth, n_descendants, n_leaves
    data/edges.parquet   one row per parent→child edge: source, target

`level`  = position of the rank in the Linnaean sequence (kingdom=0 … subform).
`depth`  = actual distance from the root in this tree (root=0).
`n_leaves` = number of leaf taxa (mostly species) in the subtree — this is the
             quantity Giseke sized his territories by, and the one Plate 2 packs on.

Reads:  data/classification.csv   (from scripts/download.py)
Writes: data/nodes.parquet, data/edges.parquet

Usage (from repo root): python flora-atlas/scripts/build_tree.py
"""

from collections import defaultdict
from pathlib import Path

import pandas as pd

SRC        = Path("data/classification.csv")
NODES_OUT  = Path("data/nodes.parquet")
EDGES_OUT  = Path("data/edges.parquet")

USECOLS = ["taxonID", "scientificName", "taxonRank",
           "parentNameUsageID", "taxonomicStatus"]

# The Linnaean sequence of ranks, coarse → fine. Index = `level`.
RANK_ORDER = [
    "kingdom", "subkingdom", "phylum", "class", "subclass",
    "superorder", "order", "suborder", "family", "subfamily",
    "supertribe", "tribe", "subtribe", "genus", "subgenus",
    "section", "subsection", "series", "subseries", "species",
    "subspecies", "variety", "subvariety", "form", "subform",
]
RANK_MAP = {r: i for i, r in enumerate(RANK_ORDER)}
UNRANKED = len(RANK_ORDER)


def load_accepted(path: Path) -> pd.DataFrame:
    print(f"Reading {path} …")
    df = pd.read_csv(
        path, sep="\t", dtype=str, usecols=USECOLS,
        encoding="utf-8", engine="c", on_bad_lines="skip", quoting=3,
    )
    print(f"  {len(df):,} rows total")
    df = df[df["taxonomicStatus"] == "Accepted"].copy()
    df["taxonID"]           = df["taxonID"].str.strip()
    # Read with QUOTE_NONE (to survive HTML-laden fields like taxonRemarks),
    # so scientificName keeps its surrounding double-quotes — strip them here.
    df["scientificName"]    = df["scientificName"].str.strip().str.strip('"').str.strip().fillna("")
    df["taxonRank"]         = df["taxonRank"].str.strip().str.lower().fillna("unranked")
    df["parentNameUsageID"] = df["parentNameUsageID"].str.strip()
    df = df.dropna(subset=["taxonID"]).drop_duplicates(subset=["taxonID"])
    print(f"  {len(df):,} accepted taxa")
    return df


def build(df: pd.DataFrame):
    ids = set(df["taxonID"])
    parent = dict(zip(df["taxonID"], df["parentNameUsageID"]))
    # An edge is valid only when the parent is itself an accepted taxon.
    children = defaultdict(list)
    roots = []
    for tid, pid in parent.items():
        if pid in ids and pid != tid:
            children[pid].append(tid)
        else:
            roots.append(tid)
    if len(roots) != 1:
        print(f"  ! expected 1 root, found {len(roots)}: {roots[:5]}")
    root = roots[0]

    # depth — BFS from root
    depth = {root: 0}
    queue = [root]
    while queue:
        nxt = []
        for n in queue:
            for c in children.get(n, []):
                depth[c] = depth[n] + 1
                nxt.append(c)
        queue = nxt

    # subtree sizes — iterative post-order (453k nodes, no recursion limit)
    n_desc = {}
    n_leaf = {}
    stack = [(root, False)]
    while stack:
        node, seen = stack.pop()
        kids = children.get(node, [])
        if seen:
            n_desc[node] = 1 + sum(n_desc[k] for k in kids)
            n_leaf[node] = 1 if not kids else sum(n_leaf[k] for k in kids)
        else:
            stack.append((node, True))
            for k in kids:
                stack.append((k, False))
    return root, children, depth, n_desc, n_leaf


def main() -> None:
    df = load_accepted(SRC)
    print("Building tree …")
    root, children, depth, n_desc, n_leaf = build(df)
    print(f"  root: {df.set_index('taxonID').loc[root, 'scientificName']}  "
          f"[{df.set_index('taxonID').loc[root, 'taxonRank']}]")
    print(f"  max depth: {max(depth.values())}")

    ids = set(df["taxonID"])
    # Valid parent = an accepted taxon other than self; otherwise <NA> (the root).
    raw_parent = df["parentNameUsageID"]
    valid = raw_parent.isin(ids) & (raw_parent != df["taxonID"])
    clean_parent = raw_parent.where(valid)

    nodes = pd.DataFrame({
        "taxonID": df["taxonID"].values,
        "label":   df["scientificName"].values,
        "rank":    df["taxonRank"].values,
        "parent":  clean_parent.values,
    })
    nodes["level"]         = nodes["rank"].map(RANK_MAP).fillna(UNRANKED).astype("int16")
    nodes["depth"]         = nodes["taxonID"].map(depth).astype("int16")
    nodes["n_descendants"] = nodes["taxonID"].map(n_desc).astype("int32")
    nodes["n_leaves"]      = nodes["taxonID"].map(n_leaf).astype("int32")
    nodes = nodes[["taxonID", "label", "rank", "level",
                   "parent", "depth", "n_descendants", "n_leaves"]]

    edges = pd.DataFrame({
        "source": clean_parent.values,
        "target": df["taxonID"].values,
    }).dropna(subset=["source"])

    NODES_OUT.parent.mkdir(exist_ok=True)
    nodes.to_parquet(NODES_OUT, index=False)
    edges.to_parquet(EDGES_OUT, index=False)
    print(f"Wrote {NODES_OUT}  ({len(nodes):,} nodes, {NODES_OUT.stat().st_size/1e6:.1f} MB)")
    print(f"Wrote {EDGES_OUT}  ({len(edges):,} edges, {EDGES_OUT.stat().st_size/1e6:.1f} MB)")
    print("Done.")


if __name__ == "__main__":
    main()
