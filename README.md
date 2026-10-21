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
          wcvp_      wcvp_download.py  → wcvp_climate.csv,        (biomes and native continents
                                         wcvp_continents.csv       from Kew's WCVP, ignored)
          tree_      tree_build.py     → tree_dataset.parquet
          web_       web_export.py     → web_inf.json, web_int.bin, web_txt.txt.gz
```

- **`wfo_`**: the source. The WFO Plant List, June 2026 release (Zenodo record
  [20782718](https://doi.org/10.5281/zenodo.20782718)); a tab-separated Darwin Core file,
  ~950 MB.
- **`wcvp_`**: the biomes and continents. Kew's World Checklist of Vascular Plants (June
  2026) gives each species a biome from its native range (wet tropical, temperate, …)
  and that range by area, which WFO lacks; only the biome and the range's continents
  (TDWG's nine; not where introduced, extinct or doubtful) are kept, by IPNI ID, for
  the 82% of species it matches (none for mosses and liverworts, which are not vascular).
- **`tree_`**: the accepted taxa as one tree: 454,635 nodes, 382,386 species. Each node
  has its parent, rank, depth, major group (Angiosperms, mosses, ferns…) and subtree
  sizes, including its species count, and how many synonyms point to it (synonyms
  themselves are not in the tree); and, for the page's hover, its authorship,
  publication, nomenclatural status, curating network, dates, basionym and links
  (IPNI, and a page elsewhere), and each species' biome and native continents (its
  infraspecific taxa have its own too). Rows are in tree order, siblings alphabetical, so
  every clade is a contiguous run. This is all the radial tree needs.
- **`web_`**: the tree in a compact form for the browser: information (`inf`: counts,
  column layout, rank, group, status, source, biome and continent names), integers (`int`:
  parent, rank, group, counts, status, source, dates, biome and continents per node) and text (`txt`, gzipped: one line per
  node, its name, WFO ID, authorship, publication, basionym and links), all in the same
  row order.

## Running

The environment is managed with [uv](https://docs.astral.sh/uv/): `pyproject.toml` lists
the dependencies (pandas, pyarrow, requests, tqdm) and `uv.lock` pins their versions. The
first `uv run` creates `.venv/` with Python 3.12+ and installs them; no manual setup.

Run the steps in this order; each reads the previous one's output:

```
uv run data/wfo_download.py                   # fetch the WFO backbone (Zenodo, ~121 MB)
uv run data/wcvp_download.py                  # fetch the biomes and continents (Kew's WCVP, ~88 MB)
uv run data/tree_build.py                     # → tree_dataset.parquet
uv run data/web_export.py                     # → web_inf.json, web_int.bin, web_txt.txt.gz
```

Run from anywhere inside the repo: uv finds `pyproject.toml` by walking up, and the
scripts find their data files next to themselves.

To view the page, install [Vite](https://vite.dev/) once with [Node](https://nodejs.org/)
and start its dev server, then open http://localhost:8000/; the page reloads itself
whenever a file in `web/` changes, and each change in the settings' panels is saved to
`web/settings.json`:

```
npm install                                   # once: Vite, into node_modules/
npm run dev                                   # (or npm start) serves web/ and the data
```

To check that a change to the page draws what it did, compare it with a commit (`HEAD`
unless another is given): the same scenario (zooms, the tree frozen part-way through its
moves, lines pointed at and clicked, a pan, flights to a taxon and to a rank) is played on
both in a headless Chrome or Brave, in a few settings, and every step's screenshot and text
compared pixel for pixel; those that differ are kept, the pixels that do marked in red. The
commit is served from a temporary git worktree, both sides on ports of their own, and no
settings file is written (see `scripts/compare.mjs`):

```
npm run compare                               # HEAD against the working copy
npm run compare -- HEAD~3 --variants none     # another commit, one settings variant
```

To build the page for a static host, and check the result:

```
npm run build                                 # → dist/: the page, its script and the web_ files, hashed
npm run preview                               # serves dist/ at http://localhost:4173/
```

`.github/workflows/pages.yml` builds `dist/` and publishes it on GitHub Pages, when run
from the Actions tab. A published page cannot save settings; the save icon downloads
them as JSON instead.

On the page, scroll with two fingers (or pinch) to zoom around the pointer, drag to
pan, and double-click to return to the whole tree. Zooming in opens the merged branches
into finer ones, without moving anything already drawn, down to a branch for every taxon.
Pointing at a branch names its taxon and highlights its lineage from the centre;
clicking pins the details, with links to WFO, POWO (or the curators' page) and IPNI,
fading the rest of the tree and marking the lineage's ranks.
The settings sit in panels on the left, in the order they apply (layout, what is shown,
colors, major groups, ranks, spacing, style); each group and rank has a box to show or
hide it, and clicking a rank's name selects it; each of these panels folds to its title.
Any coloring can also glow behind the tree, as a screen lit from behind: the tree's band,
from its first ring to the rim, tinted behind the lines, blurred, strong where they are dense
and faint round a lone one. The tint is pale, so every line keeps its contrast, and shows
what the lines stand for rather than their colors mixed: the category most of them share,
or their mean date, going grey where they disagree (its opacity and blur under style).
On the right is the search: its field (or press `/`) finds a taxon by name or WFO ID as
you type, and picking one selects it. The field also names the taxon or rank pointed at,
greyed, and holds the name of the one selected, its details pinned under it; beside it,
one button zooms to what is selected, the other clears it.

Tracked: scripts, `*.parquet`, the `web_` files, `pyproject.toml`, `uv.lock`, `package.json`,
`package-lock.json`. Ignored (regenerable): the raw CSV, the download zip, `.venv/`,
`node_modules/`, `dist/`.

## History

The matplotlib plates were removed in favour of the web version. Plates 1–6 (the single
record and the circle-packings) are recoverable in git at `54371ce`, the radial plates
7–9 at `5fd0bd7`. The single-plant step (`plant_build.py` → `plant_nymphaea_alba.json`) was
set aside to keep the pipeline simple; it is at `6263247`.
