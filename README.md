# WFO Visualization

Part of **Prompting Flora Archives**, a project between art and science on the recurring
problem of *comprehending* plant taxonomy. Its sister project,
[`physica-sacra`](https://github.com/rodighiero/physica-sacra), reads the historical
images that first tried to.

This repository holds an essay ([`CONCEPT.md`](CONCEPT.md)) and the data pipeline for a
**web version of the World Flora Online taxonomy drawn as a radial tree**: static first,
then with an interface. Python prepares the data offline; the browser lays out and draws
the tree.
Bibliography (books, papers, BibTeX) lives in Zotero, not in the repo.

## Layout

```
data/   the whole pipeline, each script beside its outputs, grouped by prefix:
          wfo_       wfo_download.py   → wfo_classification.csv   (raw WFO backbone, ignored)
          tree_      tree_build.py     → tree_dataset.parquet
          plant_     plant_build.py    → plant_<name>.json        (e.g. plant_nymphaea_alba.json)
```

- **`wfo_`**: the source. The WFO Plant List, June 2026 release (Zenodo record
  [20782718](https://doi.org/10.5281/zenodo.20782718)); a tab-separated Darwin Core file,
  ~950 MB.
- **`tree_`**: the accepted taxa as one tree: 454,635 nodes, 414,820 tips. Each node has
  its parent, rank, depth and subtree size. This is all the radial tree needs.
- **`plant_`**: the full record of one plant (lineage, Darwin Core row, synonyms,
  siblings), so the web page never reads the raw CSV. *Nymphaea alba*, the white water
  lily, is the series' "you are here" plant.

## Running

The environment is managed with [uv](https://docs.astral.sh/uv/): `pyproject.toml` lists
the dependencies (pandas, pyarrow, requests, tqdm) and `uv.lock` pins their versions. The
first `uv run` creates `.venv/` with Python 3.12+ and installs them; no manual setup.

Run the steps in this order; each reads the previous one's output:

```
uv run data/wfo_download.py                   # fetch the WFO backbone (Zenodo, ~121 MB)
uv run data/tree_build.py                     # → tree_dataset.parquet
uv run data/plant_build.py "Nymphaea alba"    # → plant_nymphaea_alba.json
```

Run from anywhere inside the repo: uv finds `pyproject.toml` by walking up, and the
scripts find their data files next to themselves.

Tracked: scripts, `*.parquet`, plant records, `pyproject.toml`, `uv.lock`. Ignored
(regenerable): the raw CSV, the download zip, `.venv/`.

## History

The matplotlib plates were removed in favour of the web version. Plates 1–6 (the single
record and the circle-packings) are recoverable in git at `54371ce`, the radial plates
7–9 at `5fd0bd7`.
