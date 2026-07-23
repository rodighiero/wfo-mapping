"""
scripts/plant_record.py — Assemble the complete WFO record for one plant.

Given a taxonID, gathers everything a plate needs to portray a single plant:
its lineage (root → leaf), its Darwin Core fields, and its synonyms. Writes a
small JSON so a renderer never has to touch the 954 MB classification file.

Reads:  data/nodes.parquet         (lineage)
        data/classification.csv     (fields + synonyms)
Writes: data/plants/<slug>.json

Usage (from repo root):
    python flora-atlas/scripts/plant_record.py wfo-0000381440
    python flora-atlas/scripts/plant_record.py "Nymphaea alba"
"""

import json
import re
import sys
from pathlib import Path

import pandas as pd

SRC     = Path("data/classification.csv")
NODES   = Path("data/nodes.parquet")
OUT_DIR = Path("data/plants")

# The full Darwin Core row, in the archive's own column order. A plate that
# wants "everything in the row" iterates this; empty fields are kept as "".
FIELDS = [
    "taxonID", "scientificNameID", "localID", "scientificName", "taxonRank",
    "parentNameUsageID", "scientificNameAuthorship", "family", "subfamily",
    "tribe", "subtribe", "genus", "subgenus", "specificEpithet",
    "infraspecificEpithet", "verbatimTaxonRank", "nomenclaturalStatus",
    "namePublishedIn", "taxonomicStatus", "acceptedNameUsageID",
    "originalNameUsageID", "nameAccordingToID", "taxonRemarks", "created",
    "modified", "references", "source", "majorGroup", "tplID",
]


def clean(s: pd.Series) -> pd.Series:
    return s.str.strip().str.strip('"').str.strip()


def clean_remarks(text: str) -> str:
    """Strip the embedded HTML and the (often truncated) trailing pointer clause."""
    text = re.sub(r"<[^>]*>", "", text)                        # drop HTML tags
    text = re.sub(r"\s*More details could be found in.*$", "", text)  # dangling ref
    return re.sub(r"\s+", " ", text).strip()


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")


def main() -> None:
    if len(sys.argv) < 2:
        sys.exit("usage: python flora-atlas/scripts/plant_record.py <taxonID|scientificName>")
    query = sys.argv[1]

    nodes = pd.read_parquet(NODES).set_index("taxonID")

    # resolve query → taxonID
    if query in nodes.index:
        tid = query
    else:
        hit = nodes[nodes["label"] == query]
        if hit.empty:
            sys.exit(f"not found: {query!r}")
        tid = hit.index[0]

    # lineage: walk parents to the root, carrying each rank's subtree size
    lineage, cur = [], tid
    while cur is not None and cur in nodes.index:
        r = nodes.loc[cur]
        lineage.append({"rank": r["rank"], "label": r["label"], "taxonID": cur,
                        "n_leaves": int(r["n_leaves"]), "n_descendants": int(r["n_descendants"])})
        cur = r["parent"] if pd.notna(r["parent"]) else None
    lineage.reverse()

    # relational context — the plant among its kin (consumed by plate 2)
    roots = nodes[nodes["parent"].isna()]
    genus = lineage[-2] if len(lineage) >= 2 else None
    sib = nodes[(nodes["parent"] == genus["taxonID"]) & (nodes["rank"] == "species")] if genus else nodes.iloc[:0]
    sib_names = sorted(sib.loc[sib.index != tid, "label"].tolist())
    kids = nodes[nodes["parent"] == tid]
    relations = {
        "total_leaves": int(roots["n_leaves"].sum()),
        "total_nodes": int(len(nodes)),
        "genus": genus["label"] if genus else "",
        "siblings": {"count": len(sib_names), "names": sib_names},
        "children": [{"rank": k["rank"], "label": k["label"], "taxonID": i}
                     for i, k in kids.iterrows()],
    }

    # fields + synonyms from the raw archive
    raw = pd.read_csv(SRC, sep="\t", dtype=str, quoting=3, usecols=FIELDS,
                      engine="c", on_bad_lines="skip", encoding="latin-1")
    for c in FIELDS:
        raw[c] = clean(raw[c])

    rec = raw[raw["taxonID"] == tid].iloc[0]
    # keep every field, blanks included, so a plate can show the whole row
    record = {c: (rec[c] if isinstance(rec[c], str) and rec[c] != "nan" else "") for c in FIELDS}
    if record["taxonRemarks"]:
        record["taxonRemarks"] = clean_remarks(record["taxonRemarks"])

    syn_df = raw[(raw["acceptedNameUsageID"] == tid) & (raw["taxonomicStatus"] == "Synonym")]
    synonyms = [
        {"scientificName": s["scientificName"],
         "authorship": s["scientificNameAuthorship"] if isinstance(s["scientificNameAuthorship"], str)
                       and s["scientificNameAuthorship"] != "nan" else ""}
        for _, s in syn_df.iterrows()
    ]

    out = {"taxonID": tid, "record": record, "lineage": lineage,
           "synonyms": synonyms, "relations": relations}
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    dest = OUT_DIR / f"{slug(record.get('scientificName', tid))}.json"
    dest.write_text(json.dumps(out, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Wrote {dest}")
    print(f"  {record.get('scientificName')} — {len(lineage)} ranks, {len(synonyms)} synonyms, "
          f"{relations['siblings']['count']} siblings, {len(relations['children'])} children")


if __name__ == "__main__":
    main()
