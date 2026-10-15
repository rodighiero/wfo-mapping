"""
data/wcvp_download.py — Fetch each species' biome and native continents from
Kew's World Checklist of Vascular Plants (WCVP, June 2026).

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

And, from its distribution file, the continents of each name's native range
(TDWG's level 1: 1 Europe, 2 Africa, 3 Asia-Temperate, 4 Asia-Tropical,
5 Australasia, 6 Pacific, 7 Northern America, 8 Southern America,
9 Antarctic), leaving out where it was introduced, is extinct or is doubtful;
a name without a range of its own takes its accepted name's, as for the
biome. Writes data/wcvp_continents.csv:

    ipni_id     as above
    continents  the continents' codes, ascending, ;-separated (e.g. 1;3)

Each file is written only when missing.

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
CONTINENTS_PATH = DATA_DIR / "wcvp_continents.csv"
ZIP_PATH = DATA_DIR / "wcvp.zip"
COLUMNS  = ["plant_name_id", "ipni_id", "climate_description", "accepted_plant_name_id"]
DIST_COLUMNS = ["plant_name_id", "continent_code_l1", "introduced", "extinct", "location_doubtful"]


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


def write(out: pd.DataFrame, path: Path, what: str) -> None:
    tmp = part(path)
    out.to_csv(tmp, index=False)
    tmp.rename(path)
    print(f"Wrote {path}  ({len(out):,} names with {what}, {path.stat().st_size / 1e6:.1f} MB)")


def climates(names: pd.DataFrame) -> pd.DataFrame:
    """Each name's biome, or its accepted name's."""
    own = names.dropna(subset=["climate_description"]).set_index("plant_name_id")["climate_description"]
    names = names.assign(climate=names["climate_description"].fillna(names["accepted_plant_name_id"].map(own)))
    out = names.dropna(subset=["ipni_id", "climate"]).drop_duplicates("ipni_id")[["ipni_id", "climate"]]
    print("  " + ", ".join(f"{n:,} {c}" for c, n in out["climate"].value_counts().items()))
    return out


def continents(names: pd.DataFrame, dist: pd.DataFrame) -> pd.DataFrame:
    """Each name's native continents, or its accepted name's."""
    native = dist[(dist["introduced"] == "0") & (dist["extinct"] == "0") & (dist["location_doubtful"] == "0")]
    native = native.dropna(subset=["continent_code_l1"]).drop_duplicates(["plant_name_id", "continent_code_l1"])
    own = native.groupby("plant_name_id")["continent_code_l1"].agg(lambda c: ";".join(sorted(c, key=int)))
    names = names.assign(continents=names["plant_name_id"].map(own).fillna(names["accepted_plant_name_id"].map(own)))
    out = names.dropna(subset=["ipni_id", "continents"]).drop_duplicates("ipni_id")[["ipni_id", "continents"]]
    several = out["continents"].str.contains(";").sum()
    print(f"  {len(out):,} names with a native range, {several:,} of them on more than one continent")
    return out


def main() -> None:
    missing = [p for p in (CSV_PATH, CONTINENTS_PATH) if not p.exists()]
    if not missing:
        print(f"Already extracted → {CSV_PATH}, {CONTINENTS_PATH}. Nothing to do.")
        return

    if not ZIP_PATH.exists():
        download(URL, ZIP_PATH)

    print(f"Reading {ZIP_PATH.name} …")
    try:
        with zipfile.ZipFile(ZIP_PATH) as z:
            with z.open("wcvp_names.csv") as src:
                names = pd.read_csv(src, sep="|", usecols=COLUMNS, dtype=str)
            if CONTINENTS_PATH in missing:
                with z.open("wcvp_distribution.csv") as src:
                    dist = pd.read_csv(src, sep="|", usecols=DIST_COLUMNS, dtype=str)
    except zipfile.BadZipFile:
        ZIP_PATH.unlink()
        sys.exit(f"Corrupt archive {ZIP_PATH.name}, deleted. Run again to re-download.")
    print(f"  {len(names):,} names")

    if CSV_PATH in missing:
        write(climates(names), CSV_PATH, "a biome")
    if CONTINENTS_PATH in missing:
        print(f"  {len(dist):,} distribution records")
        write(continents(names, dist), CONTINENTS_PATH, "a native range")
    ZIP_PATH.unlink(missing_ok=True)
    print("Done.")


if __name__ == "__main__":
    main()
