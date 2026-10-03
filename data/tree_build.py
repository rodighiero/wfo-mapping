"""
data/tree_build.py — Turn the WFO classification into the shared taxonomy tree.

Keeps only the accepted names (less those at EXCLUDED_RANKS), links each to
its parent, and measures every node. The result is the one file the radial tree is drawn from:

    data/tree_dataset.parquet   one row per accepted taxon, in tree order:
        taxonID, label, rank, level, group, parent, depth,
        n_descendants, n_leaves, n_species, n_synonyms

The tree's links are the `parent` column (empty only for the root, Plantae).

Row order is the tree order: a depth-first walk from the root, siblings sorted
alphabetically by name. Parents come before their children and every clade is
a contiguous run of rows, so the radial layout can read the rows top to bottom.
`level`  = position of the rank in WFO's rank sequence (kingdom=0 … lusus=27;
           any rank WFO does not list = 28).
`group`  = WFO's majorGroup (Angiosperms, Bryophyta, Polypodiophyta, …); empty
           for the few nodes above it (Plantae and its subkingdoms).
`depth`  = actual distance from the root in this tree (root=0).
`n_leaves` = number of leaf taxa in the subtree (species, infraspecific taxa,
             and the odd childless genus) — the tips of the drawn tree.
`n_species` = number of species in the subtree (a species counts itself);
              the size WFO itself reports for a clade.
`n_synonyms` = number of WFO synonyms that point to this taxon (its own other
               names, not its subtree's) — synonyms are not nodes of the tree.

Reads:  data/wfo_classification.csv   (from data/wfo_download.py)
Writes: data/tree_dataset.parquet

Usage: uv run data/tree_build.py
"""

from collections import defaultdict
from pathlib import Path

import pandas as pd

DATA       = Path(__file__).parent
SRC        = DATA / "wfo_classification.csv"
DATASET_OUT = DATA / "tree_dataset.parquet"

USECOLS = ["taxonID", "scientificName", "taxonRank", "parentNameUsageID",
           "taxonomicStatus", "acceptedNameUsageID", "majorGroup"]

# The sequence of ranks, coarse → fine, exactly as WFO defines it: the order of
# $ranks_table in worldflora/wfo-backbone-management config.php (less "code",
# above kingdom, and "unranked", which maps to UNRANKED). Index = `level`.
RANK_ORDER = [
    "kingdom", "subkingdom", "phylum", "class", "subclass",
    "superorder", "order", "suborder", "family", "subfamily",
    "supertribe", "tribe", "subtribe", "genus", "subgenus",
    "section", "subsection", "series", "subseries", "species",
    "subspecies", "prole", "variety", "convar", "subvariety",
    "form", "subform", "lusus",
]
RANK_MAP = {r: i for i, r in enumerate(RANK_ORDER)}
UNRANKED = len(RANK_ORDER)

# Ranks left out of the tree: prole, an old infraspecific rank no longer
# recommended, holds a single accepted taxon in WFO and would take a ring of
# its own. Children of a left-out taxon (none today) go to its parent.
EXCLUDED_RANKS = {"prole"}

# WFO codes the flowering plants as "A"; every other majorGroup is a phylum name.
GROUP_NAMES = {"A": "Angiosperms"}


def load_accepted(path: Path) -> pd.DataFrame:
    print(f"Reading {path} …")
    df = pd.read_csv(
        path, sep="\t", dtype=str, usecols=USECOLS,
        encoding="utf-8", engine="c", on_bad_lines="skip", quoting=3,
    )
    print(f"  {len(df):,} rows total")
    # synonyms are counted against the accepted name they point to, then dropped
    syn = df.loc[df["taxonomicStatus"] == "Synonym", "acceptedNameUsageID"].str.strip()
    n_syn = syn.value_counts()
    df = df[df["taxonomicStatus"] == "Accepted"].copy()
    df["taxonID"]           = df["taxonID"].str.strip()
    # Read with QUOTE_NONE (to survive HTML-laden fields like taxonRemarks),
    # so scientificName keeps its surrounding double-quotes — strip them here.
    df["scientificName"]    = df["scientificName"].str.strip().str.strip('"').str.strip().fillna("")
    df["taxonRank"]         = df["taxonRank"].str.strip().str.lower().fillna("unranked")
    df["parentNameUsageID"] = df["parentNameUsageID"].str.strip()
    df["majorGroup"]        = df["majorGroup"].str.strip().replace(GROUP_NAMES)
    df = df.dropna(subset=["taxonID"]).drop_duplicates(subset=["taxonID"])
    df["n_synonyms"]        = df["taxonID"].map(n_syn).fillna(0).astype("int32")
    df = drop_ranks(df, EXCLUDED_RANKS)
    print(f"  {len(df):,} accepted taxa, {int(df['n_synonyms'].sum()):,} of {len(syn):,} synonyms attached")
    return df


def drop_ranks(df: pd.DataFrame, ranks: set[str]) -> pd.DataFrame:
    """Leave out the taxa at `ranks`, giving their children to their parent."""
    out = df["taxonRank"].isin(ranks)
    up = dict(zip(df.loc[out, "taxonID"], df.loc[out, "parentNameUsageID"]))
    def lift(pid):
        seen = set()
        while pid in up and pid not in seen:   # through chains of left-out taxa
            seen.add(pid)
            pid = up[pid]
        return pid
    df = df[~out].copy()
    df["parentNameUsageID"] = df["parentNameUsageID"].map(lift)
    print(f"  left out {int(out.sum()):,} taxa at {', '.join(sorted(ranks))}")
    return df


def sort_key(name: str) -> str:
    """Alphabetical, ignoring case and the hybrid sign (× Aechopsis files under A)."""
    return name.removeprefix("× ").casefold()


def build(df: pd.DataFrame):
    ids = set(df["taxonID"])
    parent = dict(zip(df["taxonID"], df["parentNameUsageID"]))
    label = dict(zip(df["taxonID"], df["scientificName"]))
    is_species = dict(zip(df["taxonID"], df["taxonRank"] == "species"))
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
    for kids in children.values():
        kids.sort(key=lambda k: (sort_key(label[k]), k))

    # depth and tree order — one depth-first walk, siblings in sorted order
    depth, walk = {root: 0}, []
    stack = [root]
    while stack:
        node = stack.pop()
        walk.append(node)
        for c in reversed(children.get(node, [])):
            depth[c] = depth[node] + 1
            stack.append(c)

    # subtree sizes — parents precede children in `walk`, so going through it
    # backwards visits every child before its parent
    n_desc, n_leaf, n_sp = {}, {}, {}
    for node in reversed(walk):
        kids = children.get(node, [])
        n_desc[node] = 1 + sum(n_desc[k] for k in kids)
        n_leaf[node] = 1 if not kids else sum(n_leaf[k] for k in kids)
        n_sp[node]   = int(is_species[node]) + sum(n_sp[k] for k in kids)
    return root, walk, depth, n_desc, n_leaf, n_sp


def main() -> None:
    df = load_accepted(SRC)
    print("Building tree …")
    root, walk, depth, n_desc, n_leaf, n_sp = build(df)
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
        "group":   df["majorGroup"].values,
        "parent":  clean_parent.values,
        "n_synonyms": df["n_synonyms"].values,
    })
    nodes["level"]         = nodes["rank"].map(RANK_MAP).fillna(UNRANKED).astype("int16")
    nodes["depth"]         = nodes["taxonID"].map(depth).astype("int16")
    nodes["n_descendants"] = nodes["taxonID"].map(n_desc).astype("int32")
    nodes["n_leaves"]      = nodes["taxonID"].map(n_leaf).astype("int32")
    nodes["n_species"]     = nodes["taxonID"].map(n_sp).astype("int32")
    nodes = nodes.set_index("taxonID").loc[walk].reset_index()[[
        "taxonID", "label", "rank", "level", "group",
        "parent", "depth", "n_descendants", "n_leaves", "n_species", "n_synonyms"]]

    nodes.to_parquet(DATASET_OUT, index=False)
    print(f"Wrote {DATASET_OUT}  ({len(nodes):,} nodes, {nodes['n_species'].iloc[0]:,} species, "
          f"{DATASET_OUT.stat().st_size/1e6:.1f} MB)")
    print("Done.")


if __name__ == "__main__":
    main()
