# WFO Visualization

Part of **Prompting Flora Archives**, a project between art and science on the recurring
problem of *comprehending* plant taxonomy. Its sister project,
[`physica-sacra`](https://github.com/rodighiero/physica-sacra), reads the historical
images that first tried to.

This repository holds an essay ([`CONCEPT.md`](CONCEPT.md)) and nine visualization plates
of the World Flora Online backbone, rendered as flat information-design wireframes.
Bibliography (books, papers, BibTeX) lives in Zotero, not in the repo.

## Layout

```
data/      WFO backbone (nodes/edges *.parquet), plants/ (single-taxon records)
scripts/   download, build_tree, plant_record, plate_1–9
output/    the nine plate PNGs + contact sheet
```

## Running

Run everything **from the repo root**:

```
python scripts/download.py       # fetch the WFO backbone (Zenodo, ~121 MB)
python scripts/build_tree.py     # → data/nodes.parquet, data/edges.parquet
python scripts/plate_7.py        # → output/plate_7.png
```

Tracked: source scripts, the nine plate PNGs, WFO `*.parquet`, plant records.
Ignored (regenerable): raw downloads and derived data dumps.
