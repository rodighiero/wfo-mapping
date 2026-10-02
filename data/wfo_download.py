"""
data/wfo_download.py — Fetch the World Flora Online backbone (June 2026).

Source: WFO Plant List June 2026, Zenodo record 20782718
        https://doi.org/10.5281/zenodo.20782718
        Cited in the Zotero library as {wfo2026plantlist}.
        (Concept DOI 10.5281/zenodo.7460141 always resolves to the latest
        solstice release — WFO publishes each June and December.)

Downloads the single Darwin Core Archive (_DwC_backbone_R.zip, ~121 MB) and
extracts its tab-separated `classification` file to data/wfo_classification.csv.
The file with Darwin Core columns: taxonID, parentNameUsageID, scientificName,
taxonRank, taxonomicStatus, and the family/genus/... rank fields.

Usage: uv run data/wfo_download.py
"""

import shutil
import sys
import zipfile
from pathlib import Path

import requests
from tqdm.auto import tqdm

RECORD = "20782718"
FILE   = "_DwC_backbone_R.zip"
URL    = f"https://zenodo.org/records/{RECORD}/files/{FILE}?download=1"

DATA_DIR  = Path(__file__).parent
CSV_PATH  = DATA_DIR / "wfo_classification.csv"
ZIP_PATH  = DATA_DIR / FILE


def part(path: Path) -> Path:
    """Work-in-progress name; renamed to `path` only once complete, so an
    interrupted run never leaves a file that looks finished."""
    return path.with_name(path.name + ".part")


def download(url: str, dest: Path) -> None:
    print(f"Downloading {url} …")
    tmp = part(dest)
    with requests.get(url, stream=True, timeout=600) as r:
        r.raise_for_status()
        total = int(r.headers.get("Content-Length", 0))
        chunk = 1024 * 1024
        with open(tmp, "wb") as f:
            for piece in tqdm(
                r.iter_content(chunk_size=chunk),
                total=(total // chunk) if total else None,
                unit="MB", unit_scale=True, desc="WFO backbone",
            ):
                if piece:
                    f.write(piece)
    if total and tmp.stat().st_size != total:
        sys.exit(f"Incomplete download: {tmp.stat().st_size:,} of {total:,} bytes. Run again.")
    tmp.rename(dest)


def main() -> None:
    if CSV_PATH.exists():
        print(f"Already extracted → {CSV_PATH}. Nothing to do.")
        return

    if not ZIP_PATH.exists():
        download(URL, ZIP_PATH)

    print(f"Extracting → {CSV_PATH} …")
    tmp = part(CSV_PATH)
    try:
        with zipfile.ZipFile(ZIP_PATH) as z, z.open("classification.csv") as src, \
                open(tmp, "wb") as dst:
            shutil.copyfileobj(src, dst)
    except zipfile.BadZipFile:
        ZIP_PATH.unlink()
        sys.exit(f"Corrupt archive {ZIP_PATH.name}, deleted. Run again to re-download.")
    tmp.rename(CSV_PATH)

    ZIP_PATH.unlink(missing_ok=True)
    print(f"Extracted → {CSV_PATH}  ({CSV_PATH.stat().st_size / 1e6:.1f} MB)")
    print("Done.")


if __name__ == "__main__":
    main()
