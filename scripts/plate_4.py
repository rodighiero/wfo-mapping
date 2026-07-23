"""
scripts/plate_4.py — Plate 4: the genus, mapped.

The genus as a field of unconnected circles — information design only, flat
black on white: no palette, no serif type, no halo, no engraving, no decorative
header/subtitle/rule/reading-note/provenance prose. What is shown:

  · Good's stellar model — all 73 species of the genus as floating circles,
    connected to nothing, proximity alone implying affinity.
  · circle AREA ∝ complexity = (n_leaves − 1) + n_synonyms; placed without
    overlap by circlify's front-chain packing.
  · every circle named (epithet), labels decluttered by adjustText with leader
    lines; alba picked out (filled).

Reads:  data/nodes.parquet + data/classification.csv + data/plants/nymphaea_alba.json
Writes: flora-atlas/output/plate_4.png

Usage (from repo root): python flora-atlas/scripts/plate_4.py
"""

import json
from pathlib import Path

import circlify
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from adjustText import adjust_text
from matplotlib.patches import Circle

RECORD_JSON = Path("data/plants/nymphaea_alba.json")
NODES       = Path("data/nodes.parquet")
CLASSIF     = Path("data/classification.csv")
OUT         = Path("flora-atlas/output/plate_4.png")

DPI = 150
W_PX, H_PX = 4961, 3508
FIGSIZE = (W_PX / DPI, H_PX / DPI)

BLACK = "#000000"
GREY  = "#999999"


def synonym_counts(accepted_ids: pd.Index) -> pd.Series:
    df = pd.read_csv(CLASSIF, sep="\t", dtype=str, quoting=3,
                      usecols=["taxonomicStatus", "acceptedNameUsageID"],
                      engine="c", on_bad_lines="skip", encoding="latin-1")
    df["acceptedNameUsageID"] = df["acceptedNameUsageID"].str.strip().str.strip('"').str.strip()
    df["taxonomicStatus"] = df["taxonomicStatus"].str.strip().str.strip('"').str.strip()
    syn = df[(df["taxonomicStatus"] == "Synonym") & (df["acceptedNameUsageID"].isin(accepted_ids))]
    return syn.groupby("acceptedNameUsageID").size()


def pack_circles(desired_r: np.ndarray) -> np.ndarray:
    values = desired_r ** 2
    data = [{"id": i, "datum": float(v)} for i, v in
             sorted(enumerate(values), key=lambda t: -t[1])]
    packed = circlify.circlify(data, id_field="id", datum_field="datum")
    xy, packed_r = np.zeros((len(desired_r), 2)), np.zeros(len(desired_r))
    for c in packed:
        i = c.ex["id"]
        xy[i], packed_r[i] = (c.x, c.y), c.r
    scale = np.median(desired_r / packed_r)
    return xy * scale, packed_r * scale


def main() -> None:
    data = json.loads(RECORD_JSON.read_text(encoding="utf-8"))
    rec  = data["record"]
    genus_node = next(n for n in data["lineage"] if n["rank"] == "genus")

    nodes = pd.read_parquet(NODES).set_index("taxonID")
    sp = nodes[(nodes["parent"] == genus_node["taxonID"]) & (nodes["rank"] == "species")].copy()
    syn = synonym_counts(sp.index)
    sp["n_synonyms"] = sp.index.map(syn).fillna(0).astype(int)
    sp["complexity"] = (sp["n_leaves"] - 1) + sp["n_synonyms"]
    sp = sp.sort_values("complexity", ascending=False)

    labels     = sp["label"].tolist()
    complexity = sp["complexity"].to_numpy()
    is_alba    = sp["label"].to_numpy() == rec["scientificName"]

    R0, R_MIN = 0.062, 0.018
    cmax = max(complexity.max(), 1)
    desired_r = R_MIN + (R0 - R_MIN) * (complexity / cmax) ** (1 / 3)
    pos, radii = pack_circles(desired_r)

    fig = plt.figure(figsize=FIGSIZE, dpi=DPI)
    ax = fig.add_axes([0, 0, 1, 1]); ax.set_xlim(0, 1); ax.set_ylim(0, 1); ax.axis("off")
    L = 0.045
    ax.text(L, 0.95, f"{genus_node['label'].upper()} — {len(labels)} SPECIES, "
                     f"AREA ∝ COMPLEXITY", fontsize=24, color=BLACK, va="center")

    # ── The field — floating circles, no edges connecting them ─────────────────
    FL, FB, FW, FH = 0.045, 0.045, 0.910, 0.860
    field = fig.add_axes([FL, FB, FW, FH])
    extent = float(np.max(np.linalg.norm(pos, axis=1) + radii)) * 1.12
    field.set_xlim(-extent * (FW / FH), extent * (FW / FH))
    field.set_ylim(-extent, extent)
    field.set_aspect("equal"); field.axis("off")

    circle_patches = []
    for (x, y), r, mine in zip(pos, radii, is_alba):
        if mine:
            cp = Circle((x, y), r, facecolor=BLACK, edgecolor="none", zorder=2)
        else:
            cp = Circle((x, y), r, facecolor="none", edgecolor=GREY,
                        linewidth=1.0, zorder=2)
        field.add_patch(cp)
        circle_patches.append(cp)

    FS_MIN, FS_MAX = 11.0, 22.0
    rmin, rmax = radii.min(), radii.max()
    fontsizes = FS_MIN + (FS_MAX - FS_MIN) * ((radii - rmin) / max(rmax - rmin, 1e-9))
    fontsizes = np.where(is_alba, FS_MAX + 2, fontsizes)
    epithets = [n.split(" ", 1)[1] if " " in n else n for n in labels]

    alba_i = int(np.argmax(is_alba))
    alba_xy, alba_r = pos[alba_i], radii[alba_i]
    # alba's mark is the one solid disc — its label sits inside it, in white,
    # so it never collides with a neighbour's label
    field.text(alba_xy[0], alba_xy[1], epithets[alba_i], ha="center", va="center",
               fontsize=fontsizes[alba_i], weight="bold", color="white", zorder=3)

    texts = [
        field.text(x, y, name, ha="center", va="center", fontsize=fs,
                    color=BLACK, zorder=3)
        for i, ((x, y), fs, name) in enumerate(zip(pos, fontsizes, epithets))
        if i != alba_i
    ]
    keep = np.arange(len(pos)) != alba_i

    adjust_text(
        texts, objects=circle_patches,
        target_x=pos[keep, 0], target_y=pos[keep, 1],
        ax=field, expand=(1.15, 1.35),
        force_text=(0.3, 0.5), force_static=(0.3, 0.5), force_pull=(0.02, 0.02),
        arrowprops=dict(arrowstyle="-", color=GREY, lw=0.5, alpha=0.7,
                        shrinkA=0, shrinkB=0),
        time_lim=15,
    )

    OUT.parent.mkdir(exist_ok=True)
    fig.savefig(OUT, dpi=DPI, facecolor="white")
    print(f"Saved → {OUT}  ({W_PX}×{H_PX} px @ {DPI} DPI)")
    plt.close(fig)


if __name__ == "__main__":
    main()
