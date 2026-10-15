"""
data/wcvp_download.py — Fetch each species' biome from Kew's World Checklist
of Vascular Plants (WCVP, June 2026).

Source: World Checklist of Vascular Plants, Royal Botanic Gardens, Kew
        https://sftp.kew.org/pub/data-repositories/WCVP/wcvp.zip
        (Govaerts et al. 2021, doi:10.1038/s41597-021-00997-6)

Downloads the checklist (wcvp.zip, ~88 MB) and keeps, from its names file,
the one field WFO lacks: `climate_description`, the biome Kew gives each
taxon from its native range (wet tropical, temperate, …; Plants of the World
Online shows it as "biome"). A name without one of its own takes its
accepted name's, as a synonym WFO accepts may be one WCVP sinks. Mosses and
liverworts, not vascular, have none. Writes data/wcvp_climate.csv:

    ipni_id   the name's IPNI identifier, as in WFO's scientificNameID less
              its urn:lsid:ipni.org:names: prefix
    climate   its biome

Usage: uv run data/wcvp_download.py
"""

import sys
import zipfile
from pathlib import Path

import pandas as pd
import requests
from tqdm.auto import tqdm

URL = "https://sftp.kew.org/pub/data-repositories/WCVP/wcvp.zip"

DATA_DIR = Path(__file__).parent
CSV_PATH = DATA_DIR / "wcvp_climate.csv"
ZIP_PATH = DATA_DIR / "wcvp.zip"
COLUMNS  = ["plant_name_id", "ipni_id", "climate_description", "accepted_plant_name_id"]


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
                unit="MB", unit_scale=True, desc="WCVP",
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

    print(f"Reading the names in {ZIP_PATH.name} …")
    try:
        with zipfile.ZipFile(ZIP_PATH) as z, z.open("wcvp_names.csv") as src:
            names = pd.read_csv(src, sep="|", usecols=COLUMNS, dtype=str)
    except zipfile.BadZipFile:
        ZIP_PATH.unlink()
        sys.exit(f"Corrupt archive {ZIP_PATH.name}, deleted. Run again to re-download.")
    print(f"  {len(names):,} names")

    # each name's biome, or its accepted name's
    own = names.dropna(subset=["climate_description"]).set_index("plant_name_id")["climate_description"]
    names["climate"] = names["climate_description"].fillna(names["accepted_plant_name_id"].map(own))
    out = names.dropna(subset=["ipni_id", "climate"]).drop_duplicates("ipni_id")[["ipni_id", "climate"]]
    print("  " + ", ".join(f"{n:,} {c}" for c, n in out["climate"].value_counts().items()))

    tmp = part(CSV_PATH)
    out.to_csv(tmp, index=False)
    tmp.rename(CSV_PATH)
    ZIP_PATH.unlink(missing_ok=True)
    print(f"Wrote {CSV_PATH}  ({len(out):,} names with a biome, {CSV_PATH.stat().st_size / 1e6:.1f} MB)")
    print("Done.")


if __name__ == "__main__":
    main()
