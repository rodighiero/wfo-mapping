"""
data/download.py — Fetch the World Flora Online backbone (June 2026).

Source: WFO Plant List June 2026, Zenodo record 20782718
        https://doi.org/10.5281/zenodo.20782718
        Cited in references/references.bib as {wfo2026plantlist}.
        (Concept DOI 10.5281/zenodo.7460141 always resolves to the latest
        solstice release — WFO publishes each June and December.)

Downloads the single Darwin Core Archive (_DwC_backbone_R.zip, ~121 MB) and
extracts it into data/. The archive holds a tab-separated `classification`
file with Darwin Core columns: taxonID, parentNameUsageID, scientificName,
taxonRank, taxonomicStatus, and the family/genus/... rank fields.

Usage (from repo root): python flora-atlas/scripts/download.py
"""

import zipfile
from pathlib import Path

import requests
from tqdm.auto import tqdm

RECORD = "20782718"
FILE   = "_DwC_backbone_R.zip"
URL    = f"https://zenodo.org/records/{RECORD}/files/{FILE}?download=1"

DATA_DIR  = Path("data")
CSV_PATH  = DATA_DIR / "classification.csv"
ZIP_PATH  = Path(FILE)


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

    print(f"Extracting → {DATA_DIR} …")
    DATA_DIR.mkdir(exist_ok=True)
    with zipfile.ZipFile(ZIP_PATH) as z:
        z.extractall(DATA_DIR)

    ZIP_PATH.unlink(missing_ok=True)
    print(f"Extracted → {CSV_PATH}  ({CSV_PATH.stat().st_size / 1e6:.1f} MB)")
    print("Done.")


if __name__ == "__main__":
    main()
