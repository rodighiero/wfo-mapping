# WFO Visualization

Part of **Prompting Flora Archives**, a project between art and science on the recurring
problem of *comprehending* plant taxonomy. Its sister project,
[`physica-sacra`](https://github.com/rodighiero/physica-sacra), reads the historical
images that first tried to.

This repository holds an essay ([`CONCEPT.md`](CONCEPT.md)) and the data pipeline for a
web version of the World Flora Online taxonomy as a radial tree. The matplotlib plates
were removed: plates 1–6 are recoverable in git at `54371ce`, the radial plates 7–9 at
`5fd0bd7`.
Bibliography (books, papers, BibTeX) lives in Zotero, not in the repo.

## Layout

```
data/   the whole pipeline, each script beside its outputs, grouped by prefix:
          wfo_     wfo_download.py  → wfo_classification.csv   (raw WFO backbone, ignored)
          tree_    tree_build.py    → tree_nodes.parquet, tree_edges.parquet
          plant_   plant_build.py   → plant_<name>.json        (e.g. plant_nymphaea_alba.json)
```

## Running

The scripts find their files next to themselves, so they run from any directory:

```
python data/wfo_download.py                   # fetch the WFO backbone (Zenodo, ~121 MB)
python data/tree_build.py                     # → tree_nodes.parquet, tree_edges.parquet
python data/plant_build.py "Nymphaea alba"    # → plant_nymphaea_alba.json
```

Tracked: source scripts, WFO `*.parquet`, plant records.
Ignored (regenerable): raw downloads and derived data dumps.
