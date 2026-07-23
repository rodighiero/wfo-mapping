# Copilot Instructions for Prompting Flora Archives

## Project Overview

**Prompting Flora Archives** is a computational visualization project that presents nine artistic/scientific plates exploring plant taxonomy and the visual languages used to comprehend large botanical datasets. The work stages an argument about comprehension, projection, and loss—how every visualization trades something to make an abstract order thinkable.

Each plate uses a different historical precedent, computational method, and cognitive operation:
- **Group 1** (plates 1–3): One water lily (*Nymphaea alba*) from the inside out
- **Group 2** (plates 4–6): The same visualization method (circle-packing/containment) scaled from genus → family → order
- **Group 3** (plates 7–9): The three canonical visual languages (map, tree, tree-of-life) at full backbone scale

Reference: `CONCEPT.md` for full premise and plate descriptions.

## Data Pipeline & Architecture

The project follows a strict data-processing pipeline:

```
scripts/download.py
  ↓ downloads 954 MB WFO Darwin Core CSV
  → data/classification.csv (raw World Flora Online backbone)

scripts/build_tree.py
  ↓ reads classification.csv, processes accepted taxa
  → data/nodes.parquet (columns: taxonID, label, rank, level, parent, depth, n_descendants, n_leaves)
  → data/edges.parquet (columns: source, target; one row per edge)

scripts/plant_record.py (called by plate scripts)
  ↓ assembles complete record for one plant (taxonID or scientific name)
  → data/plants/<slug>.json (lineage, Darwin Core fields, synonyms)

scripts/plate_*.py (plate_1.py through plate_9.py)
  ↓ reads processed data + individual plant record
  ↓ uses matplotlib to render visualization
  → plates/plate_*.png (3508×4961 px, A2 size, 150 DPI)
```

**Key file locations:**
- Raw data: `data/classification.csv` (tab-separated, Darwin Core columns, ~950 MB)
- Processed intermediate data: `data/nodes.parquet`, `data/edges.parquet`
- Individual plant records: `data/plants/<slug>.json` (small, JSON)
- Final outputs: `plates/plate_1.png` through `plates/plate_9.png`

## Running the Scripts

All commands run from the project root.

### Initial setup (one-time)
```bash
# Download WFO backbone data (~121 MB zip, ~954 MB extracted)
python scripts/download.py

# Process taxonomy into parquet (must run after download)
python scripts/build_tree.py
```

### Individual plate rendering
```bash
# Any single plate (1–9)
python scripts/plate_1.py    # The complete record
python scripts/plate_4.py    # The genus, mapped
python scripts/plate_9.py    # The tree of the whole kingdom
```

**Note:** The first time a plate runs, if the plant record (`data/plants/nymphaea_alba.json`) doesn't exist, `plant_record.py` will be called implicitly. To regenerate a record explicitly:
```bash
python scripts/plant_record.py wfo-0000381440          # by taxonID
python scripts/plant_record.py "Nymphaea alba"          # by scientific name
```

## Code Conventions

### Script structure
- Each `plate_*.py` is self-contained and independent
- Every script opens with a docstring stating:
  - What the plate renders (the cognitive operation it stages)
  - What data it reads (input files)
  - What it outputs (output file path)
  - Usage (how to run it from project root)
- Scripts use `Path` from `pathlib` for all file paths
- Hard-coded constants (DPI, dimensions, colors, fonts) are at the top, after imports and before logic

### Naming conventions
- Scripts: `plate_*.py` (1–9), utility scripts: `download.py`, `build_tree.py`, `plant_record.py`
- Data files: lowercase with underscores (`classification.csv`, `nodes.parquet`, `edges.parquet`)
- Output images: `plate_1.png` through `plate_9.png`
- Plant records: `data/plants/<slug>.json` (slug derived from scientific name, lowercase with underscores)
- Constants in UPPER_SNAKE_CASE (e.g., `RECORD_JSON`, `OUT`, `DPI`)

### Data format conventions
- **CSV files** (raw WFO data): tab-separated, UTF-8 encoding, Darwin Core columns
- **Parquet files** (intermediate): preferred for large tabular data (efficiency, type safety)
- **JSON files** (plant records): one JSON file per plant, with structure: `{"record": {...}, "lineage": [...], "synonyms": [...]}`
- **PNG output**: always 3508×4961 px (A2 size) @ 150 DPI, RGB, white background

### Taxonomy / Darwin Core conventions
- All taxon IDs follow WFO format: `wfo-XXXXXXXXXX` (10 digits)
- Rank order is Linnaean: kingdom → subkingdom → phylum → ... → subform (25 ranks defined in `build_tree.py`)
- Taxonomy is **tree-shaped**: one parent per taxon (except root), all accepted taxa
- Color scheme: `BLACK = "#000000"`, `GREY = "#999999"` (default, overridable per plate)

### Python style
- Type hints are used (e.g., `def main() -> None:`)
- Imports grouped: standard library, third-party, local
- Path construction uses `Path` objects consistently
- Comments are minimal; docstrings do the heavy lifting
- Dependencies: `pandas`, `matplotlib`, `requests`, `tqdm`, `circlify`, `adjustText` (no requirements.txt—versions documented in `.claude/settings.local.json`)

## Important Details

### Circle-packing layout
Several plates (4, 5, 6) use `circlify` for circle-packing (inspired by Giseke's territorial model). Circle area encodes complexity:
- `area ∝ (n_leaves − 1) + n_synonyms`
- Labels are positioned and decluttered using `adjustText` library
- The focal taxon (*Nymphaea alba*) is always filled/highlighted; others are outlines

### Tree rendering
Plates 8 and 9 render trees. Plate 9 (full backbone, 414,820 tips) uses a radial tree layout with taxonomic depth as radius; largest orders are labeled on the rim.

### Important: taxonomy consistency
- `build_tree.py` filters for **accepted taxa only** (`taxonomicStatus == "Accepted"`)
- Synonyms are tracked separately in individual plant records
- The tree is constructed from `parentNameUsageID` relationships
- Depth and level calculations are critical for scaling and layout

## Testing & Validation

There is **no automated test suite**. Validation is manual and visual:
- Run individual plate scripts and inspect output PNG visually
- Check that plate dimensions are correct (3508×4961 px)
- Verify that no matplotlib warnings are raised
- For data integrity: sample records using `plant_record.py` and inspect the JSON output

## Additional Resources

- `CONCEPT.md` — full project premise, plate descriptions, and argument
- `references/references.bib` — BibTeX references for historical precedents and datasets
- `references/` subdirectories — scanned books and papers cited in the work
- `.claude/settings.local.json` — Claude assistant configuration for this repository

## When Adding or Modifying Plates

1. Follow the existing script template (docstring → imports → constants → main() function)
2. Read from `data/nodes.parquet` and `data/edges.parquet` (or individual plant records)
3. Use matplotlib's figure/axes API (see existing plates for pattern)
4. Output to `plates/plate_N.png` at 3508×4961 px, 150 DPI
5. Document your input/output in the docstring
6. Test by running the script and visually inspecting the output

## Known Quirks

- `download.py` is idempotent: if the extracted CSV already exists, it skips re-downloading
- `build_tree.py` reads the entire 954 MB CSV into memory; expect ~5–10 seconds runtime
- Plant record lookup (by name or ID) is case-insensitive and fuzzy; the script will report if it finds no match
- PNG output includes EXIF/metadata stripping (clean files, no dependencies on PIL/Pillow)
