# WFO Mapping

Part of **Prompting Flora Archives**, a project between art and science on the recurring
problem of *comprehending* plant taxonomy. Its sister project,
[`physica-sacra`](https://github.com/rodighiero/physica-sacra), reads the historical
images that first tried to.

Live: <https://rodighiero.github.io/wfo-mapping/> (the tree at `/tree/`, the globe at `/globe/`).

This repository holds an essay ([`CONCEPT.md`](CONCEPT.md)) and a **web globe of the
World Flora Online taxonomy**: the species alone, laid out on a sphere by UMAP from their
taxonomy, after Sewall Wright's adaptive landscapes, and drawn as a globe or a map. Python
prepares the data offline; the browser draws and names the globe.
Bibliography (books, papers, BibTeX) lives in Zotero, not in the repo.

## Layout

```
data/   the whole pipeline, each script beside its outputs, grouped by prefix:
          wfo_       wfo_download.py   → wfo_classification.csv   (raw WFO backbone, ignored)
          wcvp_      wcvp_download.py  → wcvp_climate.csv,        (biomes and native continents
                                         wcvp_continents.csv       from Kew's WCVP, ignored)
          tree_      tree_build.py     → tree_dataset.parquet
          web_       web_export.py     → web_inf.json, web_int.bin, web_txt.txt.gz
          landscape_ landscape_umap.py → web_landscape.bin        (the species on a sphere, by UMAP)
web/    the pages, reading data/'s web_ files through web/shared/data.js, a menu bottom right between them:
          index.html            home: the two visualizations to choose from (at /)
          globe/                the species on a sphere (at /globe/)
          tree/                 the radial tree (at /tree/)
          shared/               what both share: the data, search, inspector, colors, panels' styles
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
  themselves are not in the tree); and its authorship,
  publication, nomenclatural status, curating network, dates, basionym and links
  (IPNI, and a page elsewhere), and each species' biome and native continents (its
  infraspecific taxa have its own too). Rows are in tree order, siblings alphabetical, so
  every clade is a contiguous run.
- **`web_`**: the tree in a compact form for the browser: information (`inf`: counts,
  column layout, rank, group, status, source, biome and continent names), integers (`int`:
  parent, rank, group, counts, status, source, dates, biome and continents per node) and text (`txt`, gzipped: one line per
  node, its name, WFO ID, authorship, publication, basionym and links), all in the same
  row order. The page reads the tree's parents and ranks, and the names.
- **`landscape_`**: the species on a sphere. UMAP lays them out in three dimensions from
  their taxonomy alone (phylum, class, order, family, genus; neighbours drawn at every
  rank), each kept on the sphere; `web_landscape.bin` holds each species' longitude and
  latitude, in row order.

## Running

The environment is managed with [uv](https://docs.astral.sh/uv/): `pyproject.toml` lists
the dependencies (pandas, pyarrow, requests, tqdm, umap-learn) and `uv.lock` pins their versions. The
first `uv run` creates `.venv/` with Python 3.12+ and installs them; no manual setup.

Run the steps in this order; each reads the previous one's output:

```
uv run data/wfo_download.py                   # fetch the WFO backbone (Zenodo, ~121 MB)
uv run data/wcvp_download.py                  # fetch the biomes and continents (Kew's WCVP, ~88 MB)
uv run data/tree_build.py                     # → tree_dataset.parquet
uv run data/web_export.py                     # → web_inf.json, web_int.bin, web_txt.txt.gz
uv run data/landscape_umap.py                 # → web_landscape.bin (~6 min)
```

To tune the globe's UMAP, `scripts/umap_sweep.sh` runs it once per line of
`scripts/umap_grid.txt` (a tag and `data/landscape_umap.py`'s arguments; `--help` lists
them) on Hábrók, the University of Groningen's cluster, as Slurm jobs, through `hb`
(github.com/rodighiero/habrok, its settings in `.hb`, its packages in
`requirements-hb.txt`). Each writes `data/sweep/TAG.bin` and a `TAG.json` that measures how
well it keeps the taxonomy; `--pull` brings them back and compares them
(`scripts/umap_report.py`), and the globe shows one at `/globe/?umap=TAG`, or chosen under "UMAP layout" in its "Projection" panel (while developing, and only
with `?umap` in the URL: `/globe/?umap=` shows the menu on the page's own layout).
The page's layout, `data/web_landscape.bin`, is `repulsion0.5-e600`, from the second round
(`scripts/umap_grid2.txt`), and `landscape_umap.py`'s defaults are its settings. To run a sweep:

```
hb connect && hb init                         # once per 8 h / once
scripts/umap_sweep.sh                         # the grid, one job per layout (~5–30 min)
scripts/umap_sweep.sh --pull                  # → data/sweep/, and the comparison
```

Run from anywhere inside the repo: uv finds `pyproject.toml` by walking up, and the
scripts find their data files next to themselves.

To view the page, install [Vite](https://vite.dev/) once with [Node](https://nodejs.org/)
and start its dev server, then open http://localhost:8000/ (home; the globe at
/globe/, the tree at /tree/); a page reloads itself whenever one of its files changes, and each change
in the tree's settings panels is saved to `web/tree/settings.json`:

```
npm install                                   # once: Vite, into node_modules/
npm run dev                                   # (or npm start) serves the pages and the data
```

To check that a change to the tree draws what it did, compare it with a commit (`HEAD`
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
from the Actions tab. A published page cannot save the tree's settings; its save icon
downloads them as JSON instead.

The home page offers the two visualizations; the menu in the bottom right corner of each
switches to the other, its icon between them back home.

On the globe, every species is a white point, with elevation lines where they are dense.
Scroll (or pinch) to zoom, drag to turn the sphere (the point grabbed stays under the
pointer, and a swipe glides on), and double-click to see it as it was. The taxa named are
those of Li & Abe's MDL tree cut of the species in view, which weighs where they lie on
the screen too (so the names follow what is seen, alike in both projections), recut as
the view moves (in a worker, off the page's thread); each is named where most of its species are, the larger first and in
larger type, as many as fit inside the frame. "Naming" switches to species alone: in each
small patch of the sphere the species with the most synonyms, larger the more it has. Under
it, "size by" sets what a name's size shows: its species in view, its rank, its
direct subtaxa, all the species under it, or its synonyms. Every change in the panel is kept: in the
browser, and, through the dev server, in `web/globe/settings.json`, which the page
loads as its defaults (published with it). The panels on the left, as the
tree's (`web/shared/panels.css`, `web/shared/fold.js`), each folding to its title,
project the sphere as a globe or in Mercator's projection, and shows or hides the
species, the labels and the elevation. The globe, as Giant Shoulders draws its own, can
be seen in perspective (from five radii, the near side swelling), its far side showing
through it (blurred, fainter, its names mirrored), its names lettered on it, curving
with the surface and fading letter by letter over the rim, its species foreshortened,
small flattened discs that shrink and dim towards the rim, and its elevation lines
thinner and fainter as the surface turns away; and lit from the upper left,
with shading, a lit rim and a shadow cast on the paper. Each has its checkbox, in the
"Layers" panel, under "globe" and "light". "Elevation" sets how smooth the terrain is and how its lines are drawn (their opacity among them),
and "Type" sets the labels' font (IBM
Plex Sans, Serif or Mono), weight, smallest and largest size, halo, spacing, grain (how
close on the screen a taxon's parts may be before it is named by them instead) and
genera and the ranks below in italic, each applied as it is changed. All are kept in the
browser for the next visit.

On the tree, scroll with two fingers (or pinch) to zoom around the pointer, drag to
pan, and double-click to return to the whole tree. Zooming in opens the merged branches
into finer ones, without moving anything already drawn, down to a branch for every taxon.
Pointing at a branch names its taxon and highlights its lineage from the centre;
clicking pins the details, with links to WFO, POWO (or the curators' page) and IPNI,
fading the rest of the tree and marking the lineage's ranks.
The settings sit in panels on the left, in the order they apply (layout, what is shown,
colors, major groups, ranks, spacing, style); each group and rank has a box to show or
hide it, and clicking a rank's name selects it; each of these panels folds to its title.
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
