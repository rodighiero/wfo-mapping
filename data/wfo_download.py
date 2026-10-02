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

Usage: python data/wfo_download.py
"""

import shutil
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


def download(url: str, dest: Path) -> None:
    print(f"Downloading {url} …")
    with requests.get(url, stream=True, timeout=600) as r:
        r.raise_for_status()
        total = int(r.headers.get("Content-Length", 0))
        chunk = 1024 * 1024
        with open(dest, "wb") as f:
            for part in tqdm(
                r.iter_content(chunk_size=chunk),
                total=(total // chunk) if total else None,
                unit="MB", unit_scale=True, desc="WFO backbone",
            ):
                if part:
                    f.write(part)


def main() -> None:
    if CSV_PATH.exists():
        print(f"Already extracted → {CSV_PATH}. Nothing to do.")
        return

    if not ZIP_PATH.exists():
        download(URL, ZIP_PATH)

    print(f"Extracting → {CSV_PATH} …")
    with zipfile.ZipFile(ZIP_PATH) as z, z.open("classification.csv") as src, \
            open(CSV_PATH, "wb") as dst:
        shutil.copyfileobj(src, dst)

    ZIP_PATH.unlink(missing_ok=True)
    print(f"Extracted → {CSV_PATH}  ({CSV_PATH.stat().st_size / 1e6:.1f} MB)")
    print("Done.")


if __name__ == "__main__":
    main()
