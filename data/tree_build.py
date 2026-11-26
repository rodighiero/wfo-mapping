"""
data/tree_build.py — Turn the WFO classification into the shared taxonomy tree.

Keeps only the accepted names, links each to its parent, and measures every
node. The result is the one file the web page's data are exported from:

    data/tree_dataset.parquet   one row per accepted taxon, in tree order:
        taxonID, label, author, published, rank, level, group, parent, depth,
        n_descendants, n_leaves, n_species, n_synonyms,
        status, source, created, modified, references, ipni, basionym, biome,
        continents

The tree's links are the `parent` column (empty only for the root, Plantae).
The file also keeps, as `wfo_names` in its metadata (DataFrame.attrs), how
many names WFO lists under each taxonomic status (accepted, synonym,
unchecked), the tree's own or not.

Row order is the tree order: a depth-first walk from the root, siblings sorted
alphabetically by name. Parents come before their children and every clade is
a contiguous run of rows, so a clade can be read as a run of rows, top to bottom.
`level`  = position of the rank in WFO's rank sequence (kingdom=0 … lusus=27;
           any rank WFO does not list = 28).
`author` = the name's authorship (scientificNameAuthorship; empty if none).
`published` = where the name was published (namePublishedIn; empty if none).
`status` = the nomenclatural status (Valid, Conserved, Illegitimate, …).
`source` = who curates the name: a Taxonomic Expert Network, or Kew's checklist.
`created`, `modified` = when WFO added the record and last changed it (YYYY-MM-DD).
`references` = a page about the name elsewhere (often Kew's Plants of the World Online).
`ipni`   = the name's IPNI identifier (scientificNameID, e.g. urn:lsid:ipni.org:names:…).
`basionym` = the name, with authorship, this one was first published under
             (originalNameUsageID, which may be a synonym's); empty if none.
`group`  = WFO's majorGroup (Angiosperms, Bryophyta, Polypodiophyta, …); empty
           for the few nodes above it (Plantae and its subkingdoms).
`depth`  = actual distance from the root in this tree (root=0).
`n_leaves` = number of leaf taxa in the subtree (species, infraspecific taxa,
             and the odd childless genus) — the tips of the drawn tree.
`n_species` = number of species in the subtree (a species counts itself);
              the size WFO itself reports for a clade.
`n_synonyms` = number of WFO synonyms that point to this taxon (its own other
               names, not its subtree's) — synonyms are not nodes of the tree.
`biome`  = a species' biome in Kew's WCVP, by its IPNI identifier (wet tropical,
           temperate, …); an infraspecific taxon has its species'. Empty for
           any other taxon, and for a species WCVP gives none (mosses and
           liverworts, not vascular, all of them).
`continents` = the continents of a species' native range in WCVP, likewise:
           their TDWG codes, ascending, ;-separated (1 Europe … 9 Antarctic,
           see data/wcvp_download.py).

Reads:  data/wfo_classification.csv   (from data/wfo_download.py)
        data/wcvp_climate.csv         (from data/wcvp_download.py)
        data/wcvp_continents.csv      (likewise)
Writes: data/tree_dataset.parquet

Usage: uv run data/tree_build.py
"""

from collections import defaultdict
from hashlib import sha256
from pathlib import Path

import numpy as np
import pandas as pd

DATA       = Path(__file__).parent
SRC        = DATA / "wfo_classification.csv"
CLIMATE    = DATA / "wcvp_climate.csv"
CONTINENTS = DATA / "wcvp_continents.csv"
DATASET_OUT = DATA / "tree_dataset.parquet"

USECOLS = ["taxonID", "scientificName", "scientificNameAuthorship", "namePublishedIn",
           "taxonRank", "parentNameUsageID", "taxonomicStatus", "acceptedNameUsageID", "majorGroup",
           "nomenclaturalStatus", "source", "created", "modified", "references",
           "scientificNameID", "originalNameUsageID"]
# the text fields, stripped of the double-quotes QUOTE_NONE leaves them (see load_accepted)
TEXT_COLS = ["scientificName", "scientificNameAuthorship", "namePublishedIn", "nomenclaturalStatus",
             "source", "created", "modified", "references", "scientificNameID", "originalNameUsageID"]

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

# WFO codes the flowering plants as "A"; every other majorGroup is a phylum name.
GROUP_NAMES = {"A": "Angiosperms"}


def species_order_digest(nodes: pd.DataFrame) -> str:
    ids = nodes.loc[nodes["rank"] == "species", "taxonID"]
    return sha256("\n".join(ids).encode("utf-8")).hexdigest()


def load_accepted(path: Path) -> tuple[pd.DataFrame, dict[str, int]]:
    """The accepted taxa, and how many names WFO lists under each status."""
    print(f"Reading {path} …")
    df = pd.read_csv(
        path, sep="\t", dtype=str, usecols=USECOLS,
        encoding="utf-8", engine="c", on_bad_lines="skip", quoting=3,
    )
    print(f"  {len(df):,} rows total")
    df["taxonomicStatus"] = df["taxonomicStatus"].str.strip().str.lower()
    names = {status: int(n) for status, n in df["taxonomicStatus"].value_counts().items()}
    print("  " + ", ".join(f"{n:,} {status}" for status, n in names.items()))
    # synonyms are counted against the accepted name they point to, then dropped
    syn = df.loc[df["taxonomicStatus"] == "synonym", "acceptedNameUsageID"].str.strip()
    n_syn = syn.value_counts()
    df["taxonID"]           = df["taxonID"].str.strip()
    # Read with QUOTE_NONE (to survive HTML-laden fields like taxonRemarks),
    # so the text fields keep their surrounding double-quotes — strip them here.
    for col in TEXT_COLS:
        df[col] = df[col].str.strip().str.strip('"').str.strip().fillna("")
    # every name, with its authorship, for the basionyms, which may be any name
    full_name = (df["scientificName"] + " " + df["scientificNameAuthorship"]).str.strip()
    full_name = pd.Series(full_name.values, index=df["taxonID"].values)
    full_name = full_name[~full_name.index.duplicated()]
    df = df[df["taxonomicStatus"] == "accepted"].copy()
    df["basionym"]          = df["originalNameUsageID"].map(full_name).fillna("")
    df["taxonRank"]         = df["taxonRank"].str.strip().str.lower().fillna("unranked")
    df["parentNameUsageID"] = df["parentNameUsageID"].str.strip()
    df["majorGroup"]        = df["majorGroup"].str.strip().replace(GROUP_NAMES)
    df = df.dropna(subset=["taxonID"]).drop_duplicates(subset=["taxonID"])
    df["n_synonyms"]        = df["taxonID"].map(n_syn).fillna(0).astype("int32")
    print(f"  {len(df):,} accepted taxa, {int(df['n_synonyms'].sum()):,} of {len(syn):,} synonyms attached")
    return df, names


def parent_rows(nodes: pd.DataFrame) -> np.ndarray:
    """Resolve parent IDs to row positions in a parent-first, single-root tree."""
    ids = pd.Index(nodes["taxonID"])
    if ids.empty or ids.hasnans or not ids.is_unique:
        raise ValueError("Expected a nonempty tree with distinct, nonmissing taxon IDs")
    parents = nodes["parent"]
    rows = ids.get_indexer(parents)
    if pd.notna(parents.iloc[0]) or np.any(rows[1:] < 0):
        raise ValueError("Only the first taxon can have a missing parent")
    if np.any(rows[1:] >= np.arange(1, len(nodes))):
        raise ValueError("Each parent must precede its children")
    return rows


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
    for kids in children.values():
        kids.sort(key=lambda k: (sort_key(label[k]), k))

    # One root is expected (Plantae). A taxon whose parent is missing or not
    # accepted is a root too: keep the largest tree and leave the others out.
    if not roots:
        raise SystemExit("  ! no root: every accepted taxon has an accepted parent (a cycle?)")
    def size(r):
        n, stack = 0, [r]
        while stack:
            n += 1
            stack.extend(children.get(stack.pop(), ()))
        return n
    sizes = {r: size(r) for r in roots}
    root = max(roots, key=sizes.get)
    if len(roots) > 1:
        print(f"  ! {len(roots)} roots: keeping {label[root]} ({sizes[root]:,} taxa), leaving out "
              f"{sum(sizes.values()) - sizes[root]:,} taxa under the others: {[label[r] for r in roots if r != root][:5]}")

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


def species_ipni(nodes: pd.DataFrame) -> pd.Series:
    """Each row's nearest species' IPNI ID, including the species itself."""
    parents = parent_rows(nodes)
    species = nodes["rank"].eq("species")
    ipni = nodes["ipni"].str.removeprefix("urn:lsid:ipni.org:names:")
    ids = ipni.where(species).to_numpy(dtype=object, copy=True)
    # Parents come first. A species with no IPNI ID starts its own empty branch.
    for row in np.flatnonzero(~species.to_numpy()):
        if parents[row] >= 0:
            ids[row] = ids[parents[row]]
    return pd.Series(ids, index=nodes.index)


def wcvp_values(ipni: pd.Series, path: Path, column: str) -> pd.Series:
    if not path.exists():
        raise SystemExit(f"{path} is missing: run data/wcvp_download.py first")
    records = pd.read_csv(path, usecols=["ipni_id", column], dtype=str).dropna(subset=["ipni_id"])
    by_ipni = records.drop_duplicates("ipni_id", keep="last").set_index("ipni_id")[column]
    return ipni.map(by_ipni).fillna("")


def main() -> None:
    df, names = load_accepted(SRC)
    print("Building tree …")
    root, walk, depth, n_desc, n_leaf, n_sp = build(df)
    print(f"  root: {df.set_index('taxonID').loc[root, 'scientificName']}  "
          f"[{df.set_index('taxonID').loc[root, 'taxonRank']}]")
    print(f"  max depth: {max(depth.values())}")
    # only the taxa under the root: others (other roots' trees, cycles) are left out
    if len(walk) < len(df):
        print(f"  ! leaving out {len(df) - len(walk):,} taxa not under the root")
        df = df[df["taxonID"].isin(set(walk))]

    ids = set(df["taxonID"])
    # Valid parent = an accepted taxon other than self; otherwise <NA> (the root).
    raw_parent = df["parentNameUsageID"]
    valid = raw_parent.isin(ids) & (raw_parent != df["taxonID"])
    clean_parent = raw_parent.where(valid)

    nodes = pd.DataFrame({
        "taxonID": df["taxonID"].values,
        "label":   df["scientificName"].values,
        "author":  df["scientificNameAuthorship"].values,
        "published": df["namePublishedIn"].values,
        "status":  df["nomenclaturalStatus"].values,
        "source":  df["source"].values,
        "created": df["created"].values,
        "modified": df["modified"].values,
        "references": df["references"].values,
        "ipni":    df["scientificNameID"].values,
        "basionym": df["basionym"].values,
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
    nodes = nodes.set_index("taxonID").loc[walk].reset_index()
    ipni = species_ipni(nodes)
    nodes["biome"] = wcvp_values(ipni, CLIMATE, "climate")
    nodes["continents"] = wcvp_values(ipni, CONTINENTS, "continents")
    species = nodes["rank"] == "species"
    print(f"  {(species & (nodes['biome'] != '')).sum():,} of {species.sum():,} species with a biome in WCVP")
    print(f"  {(species & (nodes['continents'] != '')).sum():,} of {species.sum():,} species with a native range in WCVP")
    nodes = nodes[[
        "taxonID", "label", "author", "published", "rank", "level", "group",
        "parent", "depth", "n_descendants", "n_leaves", "n_species", "n_synonyms",
        "status", "source", "created", "modified", "references", "ipni", "basionym", "biome",
        "continents"]]
    nodes.attrs["wfo_names"] = names

    nodes.to_parquet(DATASET_OUT, index=False)
    print(f"Wrote {DATASET_OUT}  ({len(nodes):,} nodes, {nodes['n_species'].iloc[0]:,} species, "
          f"{DATASET_OUT.stat().st_size/1e6:.1f} MB)")
    print("Done.")


if __name__ == "__main__":
    main()
