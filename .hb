# Hábrók (University of Groningen cluster) settings for `hb` (~/GitHub/habrok):
# this repo syncs to /scratch/$HB_USER/wfo-visualization, the data's sources and
# exports, the pages and the sweep's results left behind (only
# data/tree_dataset.parquet is needed there). See scripts/umap_sweep.sh.
HB_MODULES="Python/3.12.3-GCCcore-13.3.0"
HB_TIME=01:30:00
HB_CPUS=16
HB_MEM=16G
HB_EXCLUDES="/data/*.csv /data/web_* /data/sweep/ /dist/ /web/ /scripts/*.mjs"
