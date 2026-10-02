# WFO Visualization

Part of **Prompting Flora Archives**, a project between art and science on the recurring
problem of *comprehending* plant taxonomy. Its sister project,
[`physica-sacra`](https://github.com/rodighiero/physica-sacra), reads the historical
images that first tried to.

This repository holds an essay ([`CONCEPT.md`](CONCEPT.md)) and the radial-tree plates
(7–9) of the World Flora Online backbone, rendered as flat information-design wireframes.
Plates 1–6 (the single record and the circle-packings) were cut from the pipeline; they
are recoverable in git at `54371ce`.
Bibliography (books, papers, BibTeX) lives in Zotero, not in the repo.

## Layout

```
data/      WFO backbone (nodes/edges *.parquet), plants/ (single-taxon records)
scripts/   download, build_tree, plant_record, plate_7–9
output/    the three radial-tree PNGs
```

## Running

Run everything **from the repo root**:

```
python scripts/download.py       # fetch the WFO backbone (Zenodo, ~121 MB)
python scripts/build_tree.py     # → data/nodes.parquet, data/edges.parquet
python scripts/plant_record.py "Nymphaea alba"   # → data/plants/nymphaea_alba.json (plates 7, 9)
python scripts/plate_7.py        # the kingdom, pruned to family  → output/plate_7.png
python scripts/plate_8.py        # one clade (Asterales)          → output/plate_8.png
python scripts/plate_9.py        # the whole kingdom, to species  → output/plate_9.png
```

Tracked: source scripts, the three plate PNGs, WFO `*.parquet`, plant records.
Ignored (regenerable): raw downloads and derived data dumps.
