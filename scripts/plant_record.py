"""
scripts/plant_record.py — Assemble the complete WFO record for one plant.

Given a taxonID, gathers everything a plate needs to portray a single plant:
its lineage (root → leaf), its Darwin Core fields, and its synonyms. Writes a
small JSON so a renderer never has to touch the 954 MB classification file.

Reads:  data/nodes.parquet         (lineage)
        data/classification.csv     (fields + synonyms)
Writes: data/plants/<slug>.json

Usage (from project root):
    python scripts/plant_record.py wfo-0000381440
    python scripts/plant_record.py "Nymphaea alba"
"""

import json
import re
import sys
from pathlib import Path

import pandas as pd

SRC     = Path("data/classification.csv")
NODES   = Path("data/nodes.parquet")
OUT_DIR = Path("data/plants")

FIELDS = [
    "taxonID", "scientificName", "scientificNameAuthorship", "taxonRank",
    "taxonomicStatus", "acceptedNameUsageID", "family", "genus",
    "namePublishedIn", "nomenclaturalStatus", "references", "source",
    "created", "modified", "majorGroup",
]


def clean(s: pd.Series) -> pd.Series:
    return s.str.strip().str.strip('"').str.strip()


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")


def main() -> None:
    if len(sys.argv) < 2:
        sys.exit("usage: python scripts/plant_record.py <taxonID|scientificName>")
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

    # lineage: walk parents to the root
    lineage, cur = [], tid
    while cur is not None and cur in nodes.index:
        r = nodes.loc[cur]
        lineage.append({"rank": r["rank"], "label": r["label"], "taxonID": cur})
        cur = r["parent"] if pd.notna(r["parent"]) else None
    lineage.reverse()

    # fields + synonyms from the raw archive
    raw = pd.read_csv(SRC, sep="\t", dtype=str, quoting=3, usecols=FIELDS,
                      engine="c", on_bad_lines="skip", encoding="latin-1")
    for c in FIELDS:
        raw[c] = clean(raw[c])

    rec = raw[raw["taxonID"] == tid].iloc[0]
    record = {c: rec[c] for c in FIELDS if isinstance(rec[c], str) and rec[c] and rec[c] != "nan"}

    syn_df = raw[(raw["acceptedNameUsageID"] == tid) & (raw["taxonomicStatus"] == "Synonym")]
    synonyms = [
        {"scientificName": s["scientificName"],
         "authorship": s["scientificNameAuthorship"] if isinstance(s["scientificNameAuthorship"], str)
                       and s["scientificNameAuthorship"] != "nan" else ""}
        for _, s in syn_df.iterrows()
    ]

    out = {"taxonID": tid, "record": record, "lineage": lineage, "synonyms": synonyms}
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    dest = OUT_DIR / f"{slug(record.get('scientificName', tid))}.json"
    dest.write_text(json.dumps(out, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Wrote {dest}")
    print(f"  {record.get('scientificName')} — {len(lineage)} ranks, {len(synonyms)} synonyms")


if __name__ == "__main__":
    main()
