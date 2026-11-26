"""
data/web_export.py — Write the tree in a compact form for the web page.

The browser does not read parquet: it gets the tree's columns as plain
binary arrays, in the dataset's tree order (row i = node i).

    data/web_inf.json   information: node count, each column's type and byte
                        offset, the names behind the coded columns, the
                        binary's version (the start of its SHA-256), which the
                        page checks so it never pairs files of two exports, and
                        how many names WFO lists per status (`names`), and
                        the names behind `status`, `source`, `biome` and
                        `continent`
    data/web_int.bin    integers: the columns below, one after another,
                        little-endian
    data/web_txt.txt.gz text, gzipped: one line per node, row i = node i, its
                        fields tab-separated (empty if none): scientific
                        name, WFO ID (wfo-…), authorship, where it was
                        published, basionym (with authorship), IPNI ID (less
                        the urn:lsid:ipni.org:names: prefix), and a page
                        about it elsewhere (* for Kew's Plants of the World
                        Online page for its IPNI ID, as most are)

Columns:
    parent      int32   row of the parent node (-1 for the root, Plantae);
                        always smaller than the node's own row
    level       uint8   WFO rank sequence position (kingdom=0 …), see `ranks`
    group       uint8   index into `groups` (255 = none)
    n_leaves    uint32  tips in the subtree
    n_species   uint32  species in the subtree
    n_synonyms  uint16  synonyms pointing to the node
    status      uint8   index into `statuses`, the nomenclatural status
    source      uint8   index into `sources`, who curates the name (255 = none)
    created     uint16  when WFO added the record, in days from 1970-01-01
    modified    uint16  when WFO last changed it, likewise (0 = unknown)
    year        uint16  the year its name was published, from `published`
                        (0 = none found; see published_years)
    biome       uint8   index into `biomes`, a species' biome in WCVP, an
                        infraspecific taxon's its species' (255 = none)
    continent   uint16  the continents of a species' native range in WCVP,
                        likewise: bit i set for `continents`[i] (0 = none)

Each file is written whole under a temporary name and then renamed into
place, so a page never reads one half-written.

Reads:  data/tree_dataset.parquet   (from data/tree_build.py)
Writes: data/web_int.bin, data/web_inf.json, data/web_txt.txt.gz

Usage: uv run data/web_export.py
"""

import gzip
import hashlib
import json
import os
import re
from pathlib import Path

import numpy as np
import pandas as pd

from tree_build import RANK_ORDER, parent_rows, species_order_digest

DATA     = Path(__file__).parent
DATASET  = DATA / "tree_dataset.parquet"
BIN_OUT  = DATA / "web_int.bin"
JSON_OUT = DATA / "web_inf.json"
NAMES_OUT = DATA / "web_txt.txt.gz"
OLD_NAMES = DATA / "web_txt.txt"   # the ungzipped file of earlier exports

NO_GROUP = 255
NO_SOURCE = 255
NO_BIOME = 255
# WCVP's biomes, wettest and warmest first, out to the cold: the legend's
# order. Its two catch-alls, "subtropical or tropical" and "temperate,
# subtropical or tropical", a few dozen species, are left as none.
BIOMES = ["wet tropical", "montane tropical", "seasonally dry tropical", "subtropical",
          "desert or dry shrubland", "temperate", "subalpine or subarctic"]
# TDWG's continents, as WCVP gives the native ranges: code i + 1 is
# CONTINENTS[i], bit i of the `continent` column.
CONTINENTS = ["Europe", "Africa", "Asia-Temperate", "Asia-Tropical", "Australasia", "Pacific",
              "Northern America", "Southern America", "Antarctic"]
IPNI = "urn:lsid:ipni.org:names:"
POWO = "https://powo.science.kew.org/taxon/"


def codes(values: pd.Series, none: int) -> tuple[np.ndarray, list[str]]:
    """The distinct non-empty values, most common first, and each row's index into them."""
    names = list(values[values != ""].value_counts().index)
    assert len(names) < none, f"more than {none - 1} distinct values"
    return values.map({v: i for i, v in enumerate(names)}).fillna(none).to_numpy("uint8"), names


def continent_bits(values: pd.Series) -> np.ndarray:
    """;-separated continent codes (1 …) as bits (code c: bit c - 1; 0 for none)."""
    bits = {c: 1 << (c - 1) for c in range(1, len(CONTINENTS) + 1)}
    masks = {"": 0}
    for value in values[values != ""].unique():
        mask = 0
        for code in value.split(";"):
            mask |= bits[int(code)]
        masks[value] = mask
    return values.map(masks).to_numpy("uint16")


def days(values: pd.Series) -> np.ndarray:
    """YYYY-MM-DD dates as days from 1970-01-01 (0 for none)."""
    dates = pd.to_datetime(values, format="%Y-%m-%d", errors="coerce")
    return ((dates - pd.Timestamp("1970-01-01")).dt.days).fillna(0).to_numpy("uint16")


# a year from 1500 to 2029, standing alone
YEAR = r"(?<!\d)(1[5-9]\d\d|20[0-2]\d)(?!\d)"


def published_years(values: pd.Series) -> np.ndarray:
    """The year in each publication, 0 for none: the last year in its last
    bracket that holds one, as "Kew Bull. 49: 240 (1994)" or "(1985 publ. 1986)",
    the year it came out; with none in brackets, the last year anywhere."""
    def year(text: str) -> int:
        brackets = [b for b in re.findall(r"\(([^()]*)\)", text) if re.search(YEAR, b)]
        found = re.findall(YEAR, brackets[-1] if brackets else text)
        return int(found[-1]) if found else 0
    return values.map(year).to_numpy("uint16")


def write_whole(path: Path, data: bytes) -> None:
    """Write under a temporary name, then rename: readers see old or new, never half."""
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)


def main() -> None:
    nodes = pd.read_parquet(DATASET)
    if "wfo_names" not in nodes.attrs:
        raise SystemExit(f"{DATASET} has no name counts per status: run data/tree_build.py again")
    groups = sorted(nodes["group"].dropna().unique())
    group_index = {g: i for i, g in enumerate(groups)}

    status, statuses = codes(nodes["status"].fillna(""), NO_SOURCE)
    source, sources = codes(nodes["source"].fillna(""), NO_SOURCE)
    columns = {
        "parent":     parent_rows(nodes).astype("int32"),
        "level":      nodes["level"].to_numpy("uint8"),
        "group":      nodes["group"].map(group_index).fillna(NO_GROUP).to_numpy("uint8"),
        "n_leaves":   nodes["n_leaves"].to_numpy("uint32"),
        "n_species":  nodes["n_species"].to_numpy("uint32"),
        "n_synonyms": nodes["n_synonyms"].to_numpy("uint16"),
        "status":     status,
        "source":     source,
        "created":    days(nodes["created"]),
        "modified":   days(nodes["modified"]),
        "year":       published_years(nodes["published"].fillna("")),
        "biome":      nodes["biome"].map({b: i for i, b in enumerate(BIOMES)}).fillna(NO_BIOME).to_numpy("uint8"),
        "continent":  continent_bits(nodes["continents"].fillna("")),
    }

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
        "species_order": species_order_digest(nodes),
        "columns": layout,
        "ranks": RANK_ORDER,
        "groups": groups,
        "no_group": NO_GROUP,
        "source": "WFO Plant List June 2026, doi:10.5281/zenodo.20782718",
        "names": nodes.attrs["wfo_names"],
        "statuses": statuses,
        "sources": sources,
        "no_source": NO_SOURCE,
        "biomes": BIOMES,
        "no_biome": NO_BIOME,
        "biome_source": "World Checklist of Vascular Plants, Royal Botanic Gardens, Kew, June 2026",
        "continents": CONTINENTS,
    }
    # the binary first: a page that reads the old index with it is caught by the version
    write_whole(BIN_OUT, binary)
    write_whole(JSON_OUT, (json.dumps(manifest, indent=2) + "\n").encode("utf-8"))
    # the IPNI IDs less their prefix, and the pages elsewhere less those Kew's
    # POWO has for them
    ipni = nodes["ipni"].fillna("")
    references = nodes["references"].fillna("")
    references = references.where(references != POWO + ipni, "*")
    ipni = ipni.str.removeprefix(IPNI)
    text = [nodes[c].fillna("") for c in ("label", "taxonID", "author", "published", "basionym")] + [ipni, references]
    # (tabs and line breaks inside a field would split it: none survive)
    fields = [f.str.replace(r"[\t\r\n]+", " ", regex=True) for f in text]
    lines = fields[0].str.cat(fields[1:], sep="\t")
    # (no timestamp in the gzip header: the same export gives the same file)
    write_whole(NAMES_OUT, gzip.compress(("\n".join(lines) + "\n").encode("utf-8"), mtime=0))
    OLD_NAMES.unlink(missing_ok=True)

    for p in (BIN_OUT, JSON_OUT, NAMES_OUT):
        print(f"Wrote {p}  ({p.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
