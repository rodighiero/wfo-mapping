# Prompting Flora Archives

A project between art and science on the recurring problem of *comprehending* plant
taxonomy — and on reading the historical images that first tried to. It has two tracks.

## Tracks

- **`flora-atlas/`** — the digital taxonomy. An essay ([`CONCEPT.md`](flora-atlas/CONCEPT.md))
  and nine visualization plates of the World Flora Online backbone, rendered as flat
  information-design wireframes. Scripts in `flora-atlas/scripts/`, renders in
  `flora-atlas/output/`.
- **`machine-vision/`** — the analysis of pages. A computer-vision / OCR pipeline that
  reads the Scheuchzer *Physica Sacra* engraving scans. Scripts in
  `machine-vision/scripts/`, run artifacts in `machine-vision/output/`.

## Layout

```
data/            shared inputs — WFO backbone (*.parquet), plants/, classification, physica_sacra/
physica-sacra/   Scheuchzer page scans (bought/) and Nymphaea cutouts (reference only)
flora-atlas/     scripts/, output/, CONCEPT.md
machine-vision/  scripts/, output/
```

Shared inputs (`data/`, `physica-sacra/`) live at the root; each track keeps its own code
and output. Bibliography (books, papers, BibTeX) lives in Zotero, not in the repo.

## Running

Run everything **from the repo root**:

```
python flora-atlas/scripts/plate_7.py                        # → flora-atlas/output/plate_7.png
python machine-vision/scripts/analyze_page.py <image> --output <dir>
```

Tracked: source scripts, the nine plate PNGs, WFO `*.parquet`, Physica Sacra scans.
Ignored (regenerable): raw downloads, derived data dumps, and `machine-vision/output/`.
