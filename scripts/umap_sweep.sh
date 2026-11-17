#!/bin/bash
# scripts/umap_sweep.sh — Run data/landscape_umap.py on Hábrók once per line of
# a grid (scripts/umap_grid.txt unless another is given, or only the tags
# named), each line a Slurm job, through `hb` (~/GitHub/habrok; `hb connect`
# first, and `hb init` once to build the cluster's .venv). Each writes
# data/sweep/TAG.bin and TAG.json there.
#
#   scripts/umap_sweep.sh                     # the whole grid
#   scripts/umap_sweep.sh spread0.3 nb-rich   # some of it
#   scripts/umap_sweep.sh --pull              # bring data/sweep/ back, and list it
#
# Then http://localhost:8000/landscape/?umap=TAG shows a layout, and
# scripts/umap_report.py compares them.
set -euo pipefail
cd "$(dirname "$0")/.."
GRID=scripts/umap_grid.txt

if [[ "${1:-}" == "--pull" ]]; then
  hb pull data/sweep && exec .venv/bin/python scripts/umap_report.py
fi
if [[ "${1:-}" == *.txt ]]; then GRID=$1; shift; fi

# the grid on its own descriptor: hb's ssh would read the loop's stdin
while read -r -u 3 tag args; do
  [[ -z "$tag" || "$tag" == \#* ]] && continue
  if [[ $# -gt 0 && ! " $* " == *" $tag "* ]]; then continue; fi
  # shellcheck disable=SC2086
  hb run --name "umap-$tag" -- python data/landscape_umap.py --tag "$tag" $args </dev/null
done 3< "$GRID"
echo "hb status shows them; scripts/umap_sweep.sh --pull when done."
