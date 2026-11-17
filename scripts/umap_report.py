"""
scripts/umap_report.py — Compare the layouts of the UMAP sweep
(scripts/umap_sweep.sh): one row per data/sweep/TAG.json, the measures of
data/landscape_umap.py's quality(), and a link to see each on the landscape.

    .venv/bin/python scripts/umap_report.py [measure]    # sorted by it (default: tag)

same_*: the share of a species' 10 nearest in its taxon (higher, clades kept
together); spread_*: a taxon's median angular radius in degrees (lower,
tighter); empty, densest_tenth, polar: how the sphere is covered (0, 0.1, 1
evenly).
"""

import json
import sys
from pathlib import Path

SWEEP = Path(__file__).parent.parent / "data" / "sweep"
COLUMNS = ["same_genus", "same_family", "same_order", "same_class", "spread_family", "spread_order",
           "empty", "densest_tenth", "polar"]
SHORT = ["genus", "family", "order", "class", "r.fam°", "r.ord°", "empty", "dense10", "polar"]

runs = [json.loads(f.read_text()) for f in sorted(SWEEP.glob("*.json"))]
if not runs:
    sys.exit(f"no layouts in {SWEEP}: run scripts/umap_sweep.sh, then scripts/umap_sweep.sh --pull")
by = sys.argv[1] if len(sys.argv) > 1 else "tag"
lower_first = by.startswith("spread") or by in ("empty", "densest_tenth", "polar", "tag")
runs.sort(key=lambda r: r["tag"] if by == "tag" else r["quality"][by], reverse=not lower_first)

width = max(len(r["tag"]) for r in runs)
print(f"{'tag':<{width}}  " + "  ".join(f"{s:>7}" for s in SHORT) + "   min")
for r in runs:
    q = r["quality"]
    print(f"{r['tag']:<{width}}  " + "  ".join(f"{q[c]:>7.3f}" if q[c] < 10 else f"{q[c]:>7.1f}" for c in COLUMNS)
          + f"  {r['seconds'] / 60:4.0f}")
print("\nsee one: http://localhost:8000/landscape/?umap=TAG")
