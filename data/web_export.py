"""
data/web_export.py — Write the tree in a compact form for the web page.

The browser does not read parquet: it gets only the columns the radial tree
needs, as plain binary arrays, in the dataset's tree order (row i = node i).

    data/web_inf.json   information: node count, each column's type and byte
                        offset, the names behind the coded columns, the
                        binary's version (the start of its SHA-256), which the
                        page checks so it never pairs files of two exports, and
                        how many names WFO lists per status (`names`)
    data/web_int.bin    integers: the columns below, one after another,
                        little-endian
    data/web_txt.txt    text: one line per node, row i = node i, its fields
                        tab-separated: scientific name, WFO ID (wfo-…),
                        authorship, where it was published (empty if none)

Columns:
    parent      int32   row of the parent node (-1 for the root, Plantae);
                        always smaller than the node's own row
    level       uint8   WFO rank sequence position (kingdom=0 …), see `ranks`
    group       uint8   index into `groups` (255 = none)
    n_leaves    uint32  tips in the subtree
    n_species   uint32  species in the subtree
    n_synonyms  uint16  synonyms pointing to the node

Each file is written whole under a temporary name and then renamed into
place, so a page never reads one half-written.

Reads:  data/tree_dataset.parquet   (from data/tree_build.py)
Writes: data/web_int.bin, data/web_inf.json, data/web_txt.txt

Usage: uv run data/web_export.py
"""

import hashlib
import json
import os
from pathlib import Path

import numpy as np
import pandas as pd

from tree_build import RANK_ORDER

DATA     = Path(__file__).parent
DATASET  = DATA / "tree_dataset.parquet"
BIN_OUT  = DATA / "web_int.bin"
JSON_OUT = DATA / "web_inf.json"
NAMES_OUT = DATA / "web_txt.txt"

NO_GROUP = 255


def write_whole(path: Path, data: bytes) -> None:
    """Write under a temporary name, then rename: readers see old or new, never half."""
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)


def main() -> None:
    nodes = pd.read_parquet(DATASET)
    if "wfo_names" not in nodes.attrs:
        raise SystemExit(f"{DATASET} has no name counts per status: run data/tree_build.py again")
    row = {tid: i for i, tid in enumerate(nodes["taxonID"])}
    groups = sorted(nodes["group"].dropna().unique())
    group_index = {g: i for i, g in enumerate(groups)}

    columns = {
        "parent":     nodes["parent"].map(row).fillna(-1).to_numpy("int32"),
        "level":      nodes["level"].to_numpy("uint8"),
        "group":      nodes["group"].map(group_index).fillna(NO_GROUP).to_numpy("uint8"),
        "n_leaves":   nodes["n_leaves"].to_numpy("uint32"),
        "n_species":  nodes["n_species"].to_numpy("uint32"),
        "n_synonyms": nodes["n_synonyms"].to_numpy("uint16"),
    }
    assert (columns["parent"] < np.arange(len(nodes))).all(), "rows must be in tree order"

    # Lay the columns out widest first, so every column starts at an offset
    # aligned to its own size (JavaScript typed arrays require it).
    layout, offset = {}, 0
    for name, arr in sorted(columns.items(), key=lambda kv: -kv[1].itemsize):
        layout[name] = {"type": arr.dtype.name, "offset": offset}
        offset += arr.nbytes
    binary = b"".join(columns[name].astype(columns[name].dtype.newbyteorder("<")).tobytes() for name in layout)

    manifest = {
        "count": len(nodes),
        "version": hashlib.sha256(binary).hexdigest()[:16],
        "columns": layout,
        "ranks": RANK_ORDER,
        "groups": groups,
        "no_group": NO_GROUP,
        "source": "WFO Plant List June 2026, doi:10.5281/zenodo.20782718",
        "names": nodes.attrs["wfo_names"],
    }
    # the binary first: a page that reads the old index with it is caught by the version
    write_whole(BIN_OUT, binary)
    write_whole(JSON_OUT, (json.dumps(manifest, indent=2) + "\n").encode("utf-8"))
    # (tabs and line breaks inside a field would split it: none survive)
    fields = [nodes[c].fillna("").str.replace(r"[\t\r\n]+", " ", regex=True) for c in ("label", "taxonID", "author", "published")]
    lines = fields[0].str.cat(fields[1:], sep="\t")
    write_whole(NAMES_OUT, ("\n".join(lines) + "\n").encode("utf-8"))

    for p in (BIN_OUT, JSON_OUT, NAMES_OUT):
        print(f"Wrote {p}  ({p.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
