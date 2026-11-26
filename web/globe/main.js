// The globe: the species alone, one white point each, where
// data/landscape_umap.py put them with UMAP from the taxonomy alone, on a
// sphere, drawn as a globe or as a map, Mercator's or the equal-area Equal Earth (see
// PROJECTIONS, where others can join), with elevation lines where the
// species are dense (see elevation.js and drawContours). The globe can be seen in
// perspective, its far side showing through it (see drawFarSide), its names
// lettered on it (see curvedLabel), its species foreshortened (see points),
// and lit as Giant Shoulders' glass globe is (see placeLight and drawRim),
// each switched by a checkbox. Zoom with the wheel, about the pointer (the
// whole sphere growing, past the window), turn it by dragging on it, double-click to see
// it as it was.
// Named by the taxa of Li & Abe's MDL tree cut of the species in view, as
// they lie on the screen, recut as the view moves, off the page's thread
// (cut.worker.js): each taxon
// named where most of its species are on the screen, the
// larger first and larger, as many as fit inside the frame without
// overlapping (see drawLabels); alike in every projection.

import { data, names, loadData, loadNames } from "../shared/data.js";
import { createGlyphs } from "./glyphs.js";
import { createPoints } from "./points.js";
import { demLevels, makeDem, smoothLine, sphereLines } from "./elevation.js";
import { folding } from "../shared/fold.js";
import { PROJECTIONS, PERSPECTIVE, turn, unturn, onScreen } from "./projections.js";
import { OTHER_GREY, TRAIT_COLORS, assignGroupColors, dateScale, shown as shownColor } from "../shared/colors.js";
import { DATES, MAIN_RANKS, globeAnchor, ladderOrder } from "../shared/taxa.js";
import { TURN, num } from "../shared/util.js";
import { NONE, citationLines, inspectorCells, taxonLinks, traitLines } from "../shared/inspector.js";
import { field, keepTaxon, prepareSearch, rowOfId, searchField, taxonInUrl } from "../shared/search.js";
import { defaultsSaver, readDefaults } from "../shared/defaults.js";

// The settings' panels (index.html), each folding to its title, as the
// tree's; folded at first those with data-folded, unless this browser
// kept them otherwise.
const foldable = folding("globe:folds");
for (const el of document.querySelectorAll("#settings > .panel")) foldable(el, el.dataset.title, "folded" in el.dataset);

await loadData();
const { inf, parent, level } = data;
const SPECIES = inf.ranks.indexOf("species");
// the species' rows, in row order, and UMAP's places, longitude and latitude
// in radians per species in that order
const species = [];
for (let i = 0; i < inf.count; i++) if (level[i] === SPECIES) species.push(i);
const umapRows = Uint32Array.from(species);
// ?umap=TAG (or the layout menu): a layout of the UMAP sweep instead
// (data/sweep/TAG.bin, served while developing; see scripts/umap_sweep.sh)
// (only while developing: the sweep's layouts are not in the build)
const LAYOUT = new URL("../../data/web_landscape.bin", import.meta.url), TITLE = document.title, DEV = import.meta.env.DEV;
const LAYOUT_INFO = new URL("../../data/web_landscape.json", import.meta.url);
const setTitle = (tag) => { document.title = tag ? `${tag} · ${TITLE}` : TITLE; };
async function fetchLayout(tag) {
  const path = tag ? `/data/sweep/${encodeURIComponent(tag)}` : null;
  try {
    const [binary, metadata] = await Promise.all([
      fetch(path ? `${path}.bin` : LAYOUT),
      readDefaults(path ? `${path}.json` : LAYOUT_INFO),
    ]);
    if (!binary.ok || !inf.species_order || metadata?.species_order !== inf.species_order) return null;
    const buf = await binary.arrayBuffer();
    if (buf.byteLength !== umapRows.length * 8 || !globalThis.crypto?.subtle) return null;
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
    const hex = [...digest].map((x) => x.toString(16).padStart(2, "0")).join("");
    return hex === metadata.sha256 ? new Float32Array(buf) : null;
  } catch {
    return null;
  }
}
let layoutTag = (DEV && new URLSearchParams(location.search).get("umap")) || "";
const umapXY = await fetchLayout(layoutTag);
setTitle(layoutTag);
if (!umapXY) {
  const message = layoutTag ? `Sweep layout ${layoutTag} could not be verified. Recompute it from the current tree export.`
    : "The Globe layout could not be verified. Reload or rebuild it from the current tree export.";
  document.body.prepend(Object.assign(document.createElement("p"), { textContent: message }));
  throw new Error(message);
}

// Each species' color, as [r, g, b, 255] at 4 × its place in umapRows, by
// what the colors panel shows (`coloring`), as the tree colors its
// lines (../shared/colors.js), each as the page's theme shows it: plain,
// pure white (black by day, on white paper); its major group's (the
// tree's color for it); its biome's; its continent's, when its native
// range is on one only (several: grey, as the tree's mixed clades); or
// its date added, changed, or year published, on the tree's ramps.
// Grey where it is not known.
const groupColors = assignGroupColors(data, ladderOrder(data));
const coloringField = document.getElementById("colors");
const coloring = { get value() { return coloringField.querySelector("input:checked").value; } };
function colorOfSpecies(kind) {
  if (kind === "groups") return (row) => groupColors[data.group[row]] ?? OTHER_GREY;
  if (kind === "biomes" || kind === "continents") {
    const names = inf[kind], palette = TRAIT_COLORS[kind];
    const colors = names.map((name) => palette[name] ?? OTHER_GREY);
    if (kind === "biomes") return (row) => colors[data.biome[row]] ?? OTHER_GREY;
    return (row) => {
      const bits = data.continent[row];
      return bits && !(bits & (bits - 1)) ? colors[31 - Math.clz32(bits)] ?? OTHER_GREY : OTHER_GREY;
    };
  }
  if (kind in DATES) {
    const day = data[DATES[kind].column], { step, colors } = dateScale(kind);
    return (row) => (day[row] ? colors[step[day[row]]] : OTHER_GREY);
  }
  return null;
}
function speciesColors() {
  const out = new Uint8Array(n * 4), colorOf = colorOfSpecies(coloring.value);
  if (!colorOf) {
    out.fill(document.documentElement.dataset.theme === "dark" ? 255 : 0);
    for (let k = 0; k < n; k++) out[4 * k + 3] = visible ? visible[k] * 255 : 255;
    return out;
  }
  // (each color as the theme shows it, in bytes, once)
  const bytes = new Map();
  for (let k = 0; k < n; k++) {
    const color = colorOf(umapRows[k]);
    let rgb = bytes.get(color);
    if (!rgb) bytes.set(color, (rgb = [1, 3, 5].map((i) => parseInt(shownColor(color).slice(i, i + 2), 16))));
    out[4 * k] = rgb[0]; out[4 * k + 1] = rgb[1]; out[4 * k + 2] = rgb[2]; out[4 * k + 3] = visible ? visible[k] * 255 : 255;
  }
  return out;
}
// The legend, under the choice, as the tree's: each name in its color
// (the major groups those colored, then the rest), then grey for what is
// not known; for dates, the ramp, its first, middle and last years under it.
const legendRow = document.getElementById("legend-row"), legend = document.getElementById("legend");
function showLegend() {
  const kind = coloring.value, swatch = (text, color) => Object.assign(document.createElement("span"),
    { textContent: text, style: `color: ${shownColor(color)}` });
  let items = [];
  if (kind === "groups") {
    items = inf.groups.map((name, g) => [name, groupColors[g]]).filter(([, color]) => color !== OTHER_GREY)
      .map(([name, color]) => swatch(name, color));
    items.push(swatch("other groups, or none", OTHER_GREY));
  } else if (kind === "biomes" || kind === "continents") {
    items = inf[kind].map((name) => swatch(name, TRAIT_COLORS[kind][name] ?? OTHER_GREY));
    if (kind === "continents") items.push(swatch("several", OTHER_GREY));
    items.push(swatch(kind === "biomes" ? "no biome known" : "no range known", OTHER_GREY));
  } else if (kind in DATES) {
    const { colors, labels } = dateScale(kind);
    const bar = Object.assign(document.createElement("span"), { className: "ramp" });
    bar.style.background = `linear-gradient(to right, ${colors.map(shownColor).join(", ")})`;
    const ends = Object.assign(document.createElement("span"), { className: "ends" });
    ends.append(...labels.map((y) => Object.assign(document.createElement("span"), { textContent: String(y) })));
    items = [bar, ends, swatch(DATES[kind].years ? "no year known" : "no date known", OTHER_GREY)];
  }
  legend.replaceChildren(...items);
  legendRow.hidden = !items.length;
}

// The visible labels returned by the worker.
let colors, labels;
// Each species' place on the sphere, as a unit vector (x towards longitude 0
// on the equator, y towards 90° east, z towards the north pole): projected
// on the GPU to be drawn (see points), and by cut.worker.js for the cut.
const n = umapRows.length, ux = new Float32Array(n), uy = new Float32Array(n), uz = new Float32Array(n);
// (from a layout's longitudes and latitudes, again when the layout menu changes it)
function placeSpecies(xy) {
  for (let k = 0; k < n; k++) {
    const lon = xy[2 * k], lat = xy[2 * k + 1];
    ux[k] = Math.cos(lat) * Math.cos(lon); uy[k] = Math.cos(lat) * Math.sin(lon); uz[k] = Math.sin(lat);
  }
}
placeSpecies(umapXY);

// The species shown: those of the major groups ticked in the groups' panel
// (see showGroups), 1 each at its place in umapRows (null: all of them).
// The others are not drawn (their color's alpha 0, see points), cut or
// named (cut.worker.js), pointed at, flown to, nor counted in the elevation.
let visible = null;
const shows = (k) => !visible || visible[k] === 1;
// (the groups hidden, by index in inf.groups; bumped at each change, for the cut)
const hiddenGroups = new Set();
let groupsVersion = 0;
// The elevation (see elevation.js) and how its lines are drawn (see
// drawContours): the elevation panel's settings (index.html: #lines), read
// into `lines` as they change: the elevation made again when the smoothing
// changes, the levels when their count, lowest or spacing does.
// (a panel's inputs read into `into`: a number, a checkbox's state or a
// checked radio's value; each value shown in its <output>)
function readInputs(inputs, into) {
  for (const el of inputs) {
    if (el.type === "radio") { if (el.checked) into[el.name] = el.value; continue; }
    into[el.name] = el.type === "checkbox" ? el.checked : Number(el.value);
    if (el.nextElementSibling?.tagName === "OUTPUT") el.nextElementSibling.value = el.value;
  }
}
const linesField = document.getElementById("lines"), linesInputs = [...linesField.querySelectorAll("[name]")];
const lines = {};
const readLines = () => readInputs(linesInputs, lines);
readLines();
let demSmoothing;   // the smoothing the elevation was last made with
let contourSet = null;   // the lines on the sphere, per level (see sphereLines)
// The elevation and its levels as the panel has them: the elevation made
// again when its smoothing changed (or, `again`, the species moved), the
// levels when they or the elevation did; neither for how the lines are drawn.
let dem = null, levels = [], levelsFor = null;
function remake(again = false) {
  if (again || lines.smoothing !== demSmoothing) {
    demSmoothing = lines.smoothing;
    dem = makeDem(ux, uy, uz, shows, lines.smoothing);
  }
  const key = `${lines.count}|${lines.lowest}|${lines.spacing}`;
  if (levelsFor?.dem !== dem || levelsFor.key !== key) {
    levels = demLevels(dem, lines);
    contourSet = null;
    levelsFor = { dem, key };
  }
}
// The projection drawn (see projections.js): the one chosen among the radio
// buttons, the globe in perspective when so checked, by name and as itself;
// and whether the globe's far side shows, and its names are lettered on it.
const projName = () => (projection.value === "globe" && globePerspective.checked ? "perspective" : projection.value);
const proj = () => PROJECTIONS[projName()];
const farOn = () => projection.value === "globe" && globeFar.checked;
const curvedOn = () => projection.value === "globe" && globeCurved.checked;
// One point of the sphere as the projection draws it, [x, y] in the view's
// units, or null when it is hidden, or not on `side` (−1: behind the globe).
function projectOne(view, px, py, pz, side = 1) {
  const p = proj(), t = [0, 0, 0], out = [0, 0, 0], { r, cx, cy } = view;
  turn(view, px, py, pz, t);
  if (p.place(t[0], t[1], t[2], out) !== side) return null;
  const dx = r * out[0], dy = r * out[1];
  return onScreen(p, view, dx, dy) ? [cx + dx, cy + dy] : null;
}

// (a taxon's name, its first field, kept once looked up)
const nameOf = new Map();
const labelName = (key) => {
  let name = nameOf.get(key);
  if (name === undefined && names) nameOf.set(key, (name = names[key]?.split("\t", 1)[0] ?? ""));
  return name ?? "";
};
// The labels' type, as set in its panel (see index.html), applied as it is
// changed: the font's family, its weight, the smallest and the largest size
// (CSS pixels), the halo's width, and the spacing kept between labels.
const FONTS = {
  sans: '"IBM Plex Sans", system-ui, sans-serif',
  serif: '"IBM Plex Serif", Georgia, serif',
  mono: '"IBM Plex Mono", ui-monospace, monospace',
};
const GENUS = inf.ranks.indexOf("genus");
// (the Naming panel: the label rank apart, its inputs are the type's)
const namingField = document.getElementById("naming");
const spaceLabels = document.getElementById("space-labels");
const gapSlider = document.getElementById("type-gap");
const labelRankInputs = [...namingField.querySelectorAll("[name=labelRank]")];
const labelRank = () => labelRankInputs.find((input) => input.checked).value;
const typeInputs = [...namingField.querySelectorAll("[name]:not([name=labelRank])")];
const labelType = {};
const readType = () => readInputs(typeInputs, labelType);
// a name's face: its family, weight and style (see glyphs.js)
const labelFace = () => ({
  family: FONTS[labelType.font] ?? FONTS.sans, weight: String(labelType.weight), style: "normal",
});
// (the type's font fetched, if it is not yet, and the letters drawn again)
function loadType() {
  const face = labelFace();
  document.fonts.load(`${face.weight} 16px ${face.family}`).catch(() => {})
    .then(() => { glyphs.reset(); widths.clear(); typeVersion++; updateLabelFootprints(); redraw(); });
}
// Spacing is decided on the sphere once per scale (see cut.worker.js), then
// checked on the screen too, where the projection squeezes the sphere: on
// the maps' distorted regions, and towards the globe's edge, where names
// spaced on the sphere come closer as it turns away.
const FADE = 300;
// (what the names keep clear of: the panels shown, the menu, the count;
// their boxes measured again when panels resize or scroll, or the window resizes)
const overlays = [...document.querySelectorAll("#settings > .panel, #lookup > .panel, nav.views, #count")];
let overlayBoxes = null;
const remeasure = () => {
  if (overlayBoxes === null) return;
  overlayBoxes = null;
  redraw();
};
const overlaysWatch = new ResizeObserver(remeasure);
for (const el of overlays) overlaysWatch.observe(el);
addEventListener("resize", remeasure);
document.getElementById("settings").addEventListener("scroll", remeasure);
const widths = new Map();   // each name's letters' advances, and their sum, at each face and size
function lettersOf(face, size, text) {
  const id = `${face.style}|${face.weight}|${face.family}|${size}|${text}`;
  let w = widths.get(id);
  if (!w) {
    const advances = [...text].map((ch) => [ch, glyphs.advance(face, ch, size)]);
    w = { advances, total: advances.reduce((sum, [, a]) => sum + a, 0) };
    widths.set(id, w);
  }
  return w;
}
// Use each rank's full dataset to keep label sizes stable while navigating:
// a genus by its species; a species, as "species by" has it, by its
// children (subspecies, varieties) or its synonyms (how often it was
// renamed), the other breaking ties.
const children = new Uint32Array(inf.count);
for (let i = 1; i < inf.count; i++) children[parent[i]]++;
const SPECIES_BY = { children, synonyms: data.n_synonyms };
const speciesBy = () => (labelType.speciesBy in SPECIES_BY ? labelType.speciesBy : "children");
const speciesThen = () => SPECIES_BY[speciesBy() === "children" ? "synonyms" : "children"];
const largestWeight = { genus: 1, children: 1, synonyms: 1 };
for (let i = 0; i < inf.count; i++) {
  if (level[i] === GENUS) largestWeight.genus = Math.max(largestWeight.genus, data.n_species[i]);
  if (level[i] === SPECIES) for (const by in SPECIES_BY) largestWeight[by] = Math.max(largestWeight[by], SPECIES_BY[by][i]);
}
const labelWeight = (key) => (level[key] === GENUS ? data.n_species : SPECIES_BY[speciesBy()])[key];
function labelSize(key) {
  const fraction = Math.log1p(labelWeight(key)) / Math.log1p(largestWeight[level[key] === GENUS ? "genus" : speciesBy()]);
  const small = Math.min(labelType.small, labelType.large);
  return Math.round(small + Math.abs(labelType.large - labelType.small) * fraction);
}

// Measure names in the same face as the renderer. Only the advances for
// distinct letters require a glyph lookup. Rotation and zoom reuse the result.
function updateLabelFootprints() {
  if (!names) return;
  const face = labelFace(), advances = new Map();
  const diameters = new Float32Array(inf.count);
  for (let i = 0; i < inf.count; i++) {
    if (level[i] !== GENUS && level[i] !== SPECIES) continue;
    const line = names[i];
    const end = line.indexOf("\t");
    let width = 0;
    for (const ch of (end < 0 ? line : line.slice(0, end))) {
      if (!advances.has(ch)) advances.set(ch, glyphs.advance(face, ch, 1));
      width += advances.get(ch);
    }
    const size = labelSize(i);
    diameters[i] = Math.hypot(width * size, size * 1.3) + 2 * labelType.halo + labelType.gap;
  }
  cutter.postMessage({ type: "footprints", diameters }, [diameters.buffer]);
  cutView = "";
}
let typeVersion = 0;   // invalidates cached letter metrics after a type change
// each name: { key, x, y, z (its point), tier, weight, size, alpha, listed }
const shown = new Map();
let fadedAt = 0;
function drawLabels(f, list, batch, dt) {
  const state = shown, side = 1;
  if (!names) return false;
  const p = proj(), g = spaceLabels.checked ? labelType.gap : 0, step = dt / FADE;
  overlayBoxes ??= overlays.map((el) => el.getBoundingClientRect()).filter((b) => b.width);
  const placed = overlayBoxes.map(b => [b.left, b.top, b.right, b.bottom]);
  const spaced = spaceLabels.checked;
  // (whether a label w × h centred at (x, y) shows whole)
  const fits = (x, y, w, h) => [-1, 1].every((sxn) => [-1, 1].every((syn) =>
    onScreen(p, f, x + sxn * w / 2 - f.cx, y + syn * h / 2 - f.cy)));
  const clear = (box) => !placed.some((b) => box[0] < b[2] + g && box[2] + g > b[0] && box[1] < b[3] + g && box[3] + g > b[1]);
  const curved = curvedOn();
  for (const st of state.values()) st.listed = false;
  for (const label of list ?? []) {
    let st = state.get(label.key);
    if (!st) state.set(label.key, (st = { alpha: 0 }));
    Object.assign(st, label, { listed: true });
    st.weight = labelWeight(label.key);
    st.size = labelSize(label.key);
  }
  const then = speciesThen();
  const order = [...state.values()].sort((a, b) =>
    b.listed - a.listed || a.tier - b.tier || b.weight - a.weight || then[b.key] - then[a.key] || a.key - b.key);
  let fading = false;
  const face = labelFace();
  for (const st of order) {
    const text = labelName(st.key);
    if (st.measuredSize !== st.size || st.measuredVersion !== typeVersion || st.measuredText !== text) {
      st.letters = text ? lettersOf(face, st.size, text) : { advances: [], total: 0 };
      st.measuredSize = st.size;
      st.measuredVersion = typeVersion;
      st.measuredText = text;
    }
    const { advances, total } = st.letters;
    const w = total + 4, h = st.size * 1.3;
    // where it would be set, and whether it fits there
    let letters = null, ok = false;
    if (text && curved) {
      // a first guess at its box, flat at its point: most new names are
      // left out here, before being lettered
      const t = [0, 0, 0], q = [0, 0, 0];
      turn(f, st.x, st.y, st.z, t);
      if (p.place(t[0], t[1], t[2], q) === side) {
        const gx = f.cx + f.r * q[0], gy = f.cy + f.r * q[1];
        const guess = st.listed && clear([gx - w / 2, gy - h / 2, gx + w / 2, gy + h / 2]);
        if (guess || st.alpha > 0) {
          const lettered = curvedLabel(f, st, advances, total, st.size, side);
          if (lettered) {
            letters = lettered.letters;
            ok = guess && !lettered.cut && clear(lettered.box);
            if (ok) {
              if (spaced) placed.push(lettered.box);
              labelHits.push([lettered.box, st.key]);
            }
          }
        }
      }
    } else if (text) {
      const at = projectOne(f, st.x, st.y, st.z, side);
      if (at) {
        const [x, y] = at, box = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
        ok = st.listed && fits(x, y, w, h) && clear(box);
        if (ok) {
          if (spaced) placed.push(box);
          labelHits.push([box, st.key]);
        }
        // Place each letter from left to right.
        let u = -total / 2;
        letters = advances.map(([ch, a]) => {
          const m = [1, 0, 0, 1, x + u + a / 2, y];
          u += a;
          return { ch, m, alpha: 1 };
        });
      }
    }
    // towards shown, or gone
    st.alpha = ok ? Math.min(1, st.alpha + step) : Math.max(0, st.alpha - step);
    if (st.alpha > 0 && st.alpha < 1) fading = true;
    if (st.alpha === 0 && !st.listed) { state.delete(st.key); continue; }
    if (st.alpha > 0 && letters) for (const { ch, m, alpha } of letters) glyphs.push(batch, face, ch, st.size, m, alpha * st.alpha);
  }
  return fading;
}
// A label lettered on the globe, as Giant Shoulders letters its clusters'
// names: laid out flat, upright on screen, in the plane touching the globe
// at the label's point (e level on screen, n up), each letter's middle
// carried onto the sphere by the exponential map, which keeps distances
// from the label's middle, and projected on its own, its shape the
// projection's local stretch there (measured a little way along e and n),
// so that the name curves with the globe and its letters crowd and lean
// as it wraps round. Each letter fades by how squarely the surface faces
// the viewer, from EDGE to nothing at the outline, and is gone past it, so
// a name rolls over the rim letter by letter. Behind the globe, e is left
// as it is, which runs leftwards there: the name reads mirrored. Sized for
// the globe's centre; `advances` its letters' and `total` their sum, in
// text pixels. Returns its letters, { ch, m (the letter's matrix from text
// pixels to CSS pixels), alpha }, the box round them, and whether any
// letter would reach past the globe's rim or the window (`cut`; the name
// then fades out whole rather than be clipped), or
// null when none shows.
const EDGE = 0.3;
function curvedLabel(f, l, advances, total, size, side) {
  const p = proj(), P = [0, 0, 0], q = [0, 0, 0];
  turn(f, l.x, l.y, l.z, P);
  const [px, py, pz] = P, len = Math.hypot(px, py);
  const ex = len > 1e-6 ? -py / len : 0, ey = len > 1e-6 ? px / len : 1;
  const nx = -pz * ey, ny = pz * ex, nz = px * ey - py * ex;
  const perPx = 1 / (f.r * p.centre);   // radians on the sphere per pixel of text
  // (the letter's place at (u, v) pixels of text from the label's middle,
  // into `at` as [x, y] on the screen and its depth, and its side)
  const onGlobe = (u, v, at) => {
    const a = u * perPx, b = v * perPx, r = Math.hypot(a, b), cr = Math.cos(r), sr = r < 1e-9 ? 1 : Math.sin(r) / r;
    const s = p.place(cr * px + sr * (a * ex + b * nx), cr * py + sr * (a * ey + b * ny), cr * pz + sr * b * nz, q);
    at[0] = f.cx + f.r * q[0]; at[1] = f.cy + f.r * q[1]; at[2] = q[2];
    return s;
  };
  const STEP = 0.5;
  const letters = [], at = [0, 0, 0], du = [0, 0, 0], dv = [0, 0, 0];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, u = -total / 2, cut = false;
  for (const [ch, w] of advances) {
    const mid = u + w / 2;
    u += w;
    if (onGlobe(mid, 0, at) !== side) continue;
    const reach = size * 0.65;
    const t = Math.min(1, at[2] / EDGE), alpha = t * t * (3 - 2 * t);
    if (alpha < 0.01) continue;
    if (!onScreen(p, f, at[0] - f.cx, at[1] - f.cy, reach)) { cut = true; continue; }
    onGlobe(mid + STEP, 0, du); onGlobe(mid, STEP, dv);
    const m = [(du[0] - at[0]) / STEP, (du[1] - at[1]) / STEP, -(dv[0] - at[0]) / STEP, -(dv[1] - at[1]) / STEP, at[0], at[1]];
    if (ch.trim()) letters.push({ ch, m, alpha });
    x0 = Math.min(x0, at[0] - reach); y0 = Math.min(y0, at[1] - reach);
    x1 = Math.max(x1, at[0] + reach); y1 = Math.max(y1, at[1] + reach);
  }
  return letters.length ? { letters, box: [x0, y0, x1, y1], cut } : null;
}
// A CSS color as [r, g, b] from 0 to 1 (as a canvas reads it back)
const colorProbe = document.createElement("canvas").getContext("2d");
function rgbOf(css) {
  colorProbe.fillStyle = "#000";
  colorProbe.fillStyle = css.trim();
  const hex = colorProbe.fillStyle;
  if (hex.startsWith("#")) return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = hex.match(/[\d.]+/g).map(Number);
  return [r / 255, g / 255, b / 255];
}

// The view: the sphere turned by (`lon`, `lat`), fitted to the window with a
// margin at `zoom` 1; zooming (about the pointer, see the wheel) enlarges the whole
// sphere, its outline with it, past the window; dragging on it turns the
// sphere under the pointer, in both projections.
// Three canvases, one over the other: the globe's far side, seen through it
// (see drawFarSide), blurred and faded by its CSS; the species, drawn by
// WebGL as points (projected by its shader, the species' places on the
// sphere and their colors uploaded once); and over them, in 2D, the frame,
// the elevation lines and the labels, which also takes the pointer.
const farCanvas = document.getElementById("far-side"), glCanvas = document.getElementById("points");
const canvas = document.getElementById("labels"), namesCanvas = document.getElementById("names");
const ctx = canvas.getContext("2d"), farCtx = farCanvas.getContext("2d");
// the outline, on a canvas of its own under the lines (see drawOutline)
const outlineCanvas = document.getElementById("outline"), outlineCtx = outlineCanvas.getContext("2d");
// the names, over everything, by WebGL (see glyphs.js)
const glyphs = createGlyphs(namesCanvas);
const gl = glCanvas.getContext("webgl2", { antialias: false });
if (!gl) {
  const message = "this page needs WebGL 2";
  document.body.prepend(Object.assign(document.createElement("p"), { textContent: message }));
  throw new Error(message);
}
const points = createPoints(gl, ux, uy, uz, { colorsOf: () => colors, dotsShown: () => showDots.checked, lit: () => null });
points.places();
const view = { lon: 0, lat: 0, zoom: 1 };
// (zoomed in up to MAX_ZOOM times: the densest clusters' species then
// stand apart, and float32 places still land within a hundredth of a pixel)
const MAX_ZOOM = 256;
// the projection chosen among the radio buttons, as `projection.value`
const projectionField = document.getElementById("projection");
// (read once per change, not at every call, as it is asked for per label
// and per frame)
const projection = { value: projectionField.querySelector("input:checked").value };
const readProjection = () => { projection.value = projectionField.querySelector("input:checked").value; };
projectionField.addEventListener("change", readProjection);
// (the frame's width at zoom 1: the window's less a margin, or less, for
// its height to fit, a map's frame its `aspect` as tall as wide)
const frameSide = (p = proj()) => Math.min(innerWidth - 80, (innerHeight - 80) / (p.aspect ?? 1));
function frame() {
  const w = innerWidth, h = innerHeight, p = proj(), side = frameSide(p);
  const r = p.scale(side) * view.zoom;
  return { lon: view.lon, lat: view.lat, r, cx: w / 2, cy: h / 2, frame: side / 2 * view.zoom, hw: w / 2, hh: h / 2 };
}
// A stroke `width` CSS pixels wide at `alpha`, set on `c` (drawn with the
// pixel ratio as its scale): one thinner than a device pixel is drawn one
// device pixel wide and fainter by as much, as Giant Shoulders' hairline()
// does, since a line under a pixel wide breaks into dots.
function hairline(c, width, alpha) {
  const px = width * devicePixelRatio;
  c.lineWidth = px < 1 ? 1 / devicePixelRatio : width;
  c.globalAlpha = Math.min(1, alpha * Math.min(1, px));
}
// The elevation lines: traced once on the sphere, on the elevation's own
// grid (dem: its cells' centres, round the antimeridian), whenever the
// elevation or its levels change (see sphereLines), and only projected as
// the view moves, so that they keep to the globe as it turns, the same at
// every frame, none flickering in or out as a grid fixed on the screen
// would make them. Marching squares at each level, a saddle settled by the
// cell's mean, the cells' pieces joined into lines (see elevation.js:
// traceLevel); a ring at most REFINE cells across, round a summit, traced again on a grid
// REFINE_TIMES finer over its box and a cell round it, the elevation
// bicubic there (see gridElevation), so that it reads round. Each line
// drawn as a smooth curve through its points (see smoothLine), cut where
// it leaves the side drawn, the frame or (a map) crosses the
// antimeridian; one path per level, clipped to the frame, from lines.faint
// at the lowest to lines.strong at the highest (all by lines.opacity), lines.width wide, every
// lines.index-th lines.bold wide; into `c`, of the near side, or (side −1)
// of the far one, fainter (BACK_LINES). On the globe, by depth (when so
// checked), as Giant Shoulders shades its grid: each line's runs in one of
// DEPTH_BANDS by how squarely the surface faces the viewer there, thinner
// and fainter as it turns away (LINES_FRONT, from the outline to the
// centre; LINES_BACK, behind, from the outline to the far side's centre),
// so that the lines read as lying on a ball. Only the points that shape a
// line at the scale drawn are projected: each ranked once by how far its
// line strays without it (Douglas & Peucker's, on the sphere: see
// significance), those that would move it less than SIMPLIFY px left out
// (SIMPLIFY_MOVING px while the view moves, the lines then straight anyway);
// and only the lines that can reach the window (see viewReach). A point
// within THIN px of the last one kept is left out too, and while the
// view moves (a drag, a glide, the wheel, within MOVING ms) the runs are
// drawn straight from point to point, lighter to paint than curves, then
// again as curves once it settles (MOVING ms after it last moved: see moved).
const BACK_LINES = 0.5, DEPTH_BANDS = 6, THIN = 1.5, MOVING = 200, SIMPLIFY = 0.25, SIMPLIFY_MOVING = 0.75;
let lastMove = -Infinity, settle = 0;
const moved = () => {
  lastMove = performance.now();
  clearTimeout(settle);
  settle = setTimeout(() => { redraw(); keepSettings(); }, MOVING + 20);   // (the view kept where it stopped)
};
const LINES_FRONT = { alpha: [0.45, 1], size: [0.6, 1.2] }, LINES_BACK = { alpha: [0.9, 0.7], size: [0.6, 0.5] };
// (how far from the point facing the viewer, an angle, the sphere shows in
// the window, past its edges by `margin` px (negative), the frame's where
// nearer: on the globe, at the farthest of the window's corners, π when
// one is off the sphere; on a map, as it says, see projections.js)
function viewReach(f, p, margin) {
  const X = Math.min(f.hw - margin, f.frame) / f.r, Y = Math.min(f.hh - margin, f.frame * (p.aspect ?? 1)) / f.r;
  if (p.reach) return p.reach(X, Y);
  const out = [0, 0, 0];
  return p.invert(X, Y, out) ? Math.acos(Math.max(-1, Math.min(1, out[0]))) : Math.PI;
}
function drawContours(f, c, side) {
  contourSet ??= sphereLines(dem, levels);
  const p = proj(), flat = p.flat === true;
  const banded = projection.value === "globe" && globeLineDepth.checked, bands = banded ? DEPTH_BANDS : 1;
  const paths = levels.map(() => Array.from({ length: bands }, () => new Path2D()));
  const cl = Math.cos(f.lon), sl = Math.sin(f.lon), cp = Math.cos(f.lat), sp = Math.sin(f.lat);
  // the view's direction on the sphere (what faces the viewer), for culling
  // a line whose cap is wholly on the other side of the globe's horizon
  const eye = [0, 0, 0];
  unturn(f, 1, 0, 0, eye);
  // (the horizon's angle from the eye: globe(5)'s at 1 / D)
  const horizon = Math.acos(projection.value === "globe" && globePerspective.checked ? 1 / PERSPECTIVE : 0);
  const q = [0, 0, 0], margin = -0.1 * Math.min(f.hw, f.hh), wrap = f.r * (p.halfWidth ?? Math.PI);
  // (the near side's lines culled by how far the window reaches; the points
  // kept by their significance, against SIMPLIFY px at the scale of the
  // projection's centre, or (a map) where it stretches most within the
  // window's height)
  const reach = side > 0 ? viewReach(f, p, margin) : Math.PI;
  const stretch = p.stretch ? p.stretch((f.hh - margin) / f.r) : 1;
  const moving = performance.now() - lastMove < MOVING, thin2 = THIN * THIN;
  const tol = (moving ? SIMPLIFY_MOVING : SIMPLIFY) / (f.r * p.centre * stretch);
  const run = [];
  contourSet.forEach((byLevel, l) => {
    for (const line of byLevel) {
      // (the cap's nearest and farthest angles from the eye, against the
      // horizon's and the window's reach)
      const c0 = Math.max(-1, Math.min(1, eye[0] * line.cx + eye[1] * line.cy + eye[2] * line.cz));
      const t = Math.acos(c0);
      if (t - line.radius > reach) continue;
      if (!flat && (side > 0 ? t - line.radius > horizon : t + line.radius < horizon)) continue;
      const xyz = line.xyz, sig = line.sig, m = xyz.length / 3;
      let band = -1, whole = true, px = 0;
      run.length = 0;
      const flush = (ring) => {
        if (run.length >= 4) {
          const path = paths[l][Math.max(0, band)];
          if (!moving) smoothLine(path, run, ring);
          else {
            // (a ring closed by a line back to its start: with round joins
            // and caps the same, and closePath is slow on a long path)
            path.moveTo(run[0], run[1]);
            for (let i = 2; i < run.length; i += 2) path.lineTo(run[i], run[i + 1]);
            if (ring) path.lineTo(run[0], run[1]);
          }
        }
        run.length = 0;
      };
      for (let k = 0; k < m; k++) {
        if (sig[k] < tol) continue;
        const x = xyz[3 * k], y = xyz[3 * k + 1], z = xyz[3 * k + 2];
        const a = x * cl + y * sl;
        const s = p.place(a * cp + z * sp, -x * sl + y * cl, -a * sp + z * cp, q);
        const dx = f.r * q[0], dy = f.r * q[1];
        if (s !== side || !onScreen(p, f, dx, dy, margin)) { whole = false; flush(false); band = -1; continue; }
        const X = f.cx + dx, Y = f.cy + dy;
        if (flat && run.length && Math.abs(X - px) > wrap) { whole = false; flush(false); }
        const b = banded ? Math.min(bands - 1, Math.floor(q[2] * bands)) : 0;
        if (b !== band && run.length) {
          run.push(X, Y);   // (the run reaches the next one's start, so none parts)
          whole = false;
          flush(false);
        }
        band = b;
        // (close to the last point kept: left out, unless the line's last)
        const n2 = run.length;
        if (n2 && k < m - 1 && (X - run[n2 - 2]) ** 2 + (Y - run[n2 - 1]) ** 2 < thin2) continue;
        run.push(X, Y);
        px = X;
      }
      flush(line.ring && whole);
    }
  });
  c.save();
  c.beginPath();
  p.outline(c, f.cx, f.cy, f.frame);
  c.clip();
  c.strokeStyle = getComputedStyle(document.body).getPropertyValue("--ink");
  c.lineJoin = c.lineCap = "round";
  // fainter low, stronger high: the valleys whisper, the summits speak; all
  // by lines.opacity
  const range = side < 0 ? LINES_BACK : LINES_FRONT, cue = ([lo, hi], d) => lo + (hi - lo) * d;
  paths.forEach((byBand, l) => {
    const index = lines.index > 0 && (l + 1) % lines.index === 0, height = l / Math.max(1, levels.length - 1);
    const alpha = Math.min(1, lines.faint + (lines.strong - lines.faint) * height + (index ? 0.15 : 0)) * lines.opacity * (side < 0 ? BACK_LINES : 1);
    const width = index ? lines.bold : lines.width;
    byBand.forEach((path, band) => {
      const d = (band + 0.5) / bands;
      hairline(c, width * (banded ? cue(range.size, d) : 1), alpha * (banded ? cue(range.alpha, d) : 1));
      c.stroke(path);
    });
  });
  c.restore();
}
// The far side, as Giant Shoulders shows it through its glass globe: the
// species behind the globe where they show through it, translucent, from
// BACK_SHADE[0] (points.js) at the outline (faintest there, where the far side, seen
// edge-on, piles up) to BACK_SHADE[1] at the far side's centre, then its elevation lines, on a
// canvas of its own under the near side's, blurred and faded by its CSS
// (index.html), so that the far side reads as out of focus behind the near.
// The species are drawn by WebGL and copied onto it, before the near side
// is drawn there.
function drawFarSide(f, W, H, size, shaped, d) {
  if (showDots.checked) {
    points.draw(W, H, size, -1, shaped, d, projName());
    farCtx.drawImage(glCanvas, 0, 0);
  }
  farCtx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  if (showElevation.checked) drawContours(f, farCtx, -1);
}
function draw() {
  const dpr = devicePixelRatio, w = innerWidth, h = innerHeight;
  for (const c of [farCanvas, glCanvas, outlineCanvas, canvas, namesCanvas]) {
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    }
  }
  const W = canvas.width, H = canvas.height, far = farOn();
  const f = frame(), d = { ...f, r: f.r * dpr, cx: f.cx * dpr, cy: f.cy * dpr, frame: f.frame * dpr, hw: f.hw * dpr, hh: f.hh * dpr };
  // one pixel per species, a square of more as the view zooms in, the
  // later over the earlier; foreshortened, as wide at the depth of 1, but
  // growing smoothly
  const shaped = projection.value === "globe" && globeForeshorten.checked;
  const size = shaped ? Math.max(1, Math.min(6, view.zoom / 3)) : Math.max(1, Math.min(6, Math.round(view.zoom / 3)));
  farCtx.setTransform(1, 0, 0, 1, 0, 0);
  farCtx.clearRect(0, 0, W, H);
  if (far) drawFarSide(f, W, H, size, shaped, d);
  points.draw(W, H, size, 1, shaped, d, projName());
  placeLight(f);
  drawOutline(f, W, H, dpr);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (showElevation.checked) drawContours(f, ctx, 1);
  // Read names on the facing surface, including when far-side dots are visible.
  const front = [], now = performance.now(), dt = Math.min(100, now - fadedAt);
  fadedAt = now;
  labelHits = [];
  const fading = showLabels.checked && drawLabels(f, labels, front, dt);
  const style = getComputedStyle(document.body);
  const colors = { ink: rgbOf(style.getPropertyValue("--ink")), paper: rgbOf(style.getPropertyValue("--paper")), halo: labelType.halo };
  glyphs.render(front, W, H, dpr, colors);
  if (fading) redraw();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  farCtx.setTransform(1, 0, 0, 1, 0, 0);
  recut();
}
// The globe's light, as Giant Shoulders lights its glass globe, from the
// upper left: its shading (index.html, #globe-shade: a highlight, the
// surface darkening towards the edge, the side away from the light
// shadowed), under the near side's species, over the far side; and its cast
// shadow on the paper (#globe-shadow), away from the light; both CSS, placed
// here on the globe, as large as it is zoomed, on the globe only.
const shade = document.getElementById("globe-shade"), shadow = document.getElementById("globe-shadow");
let lightAs = "";
function placeLight(f) {
  const globe = projection.value === "globe";
  const key = [globe && lightShading.checked, globe && lightShadow.checked, f.cx, f.cy, f.r].join();
  if (key === lightAs) return;
  lightAs = key;
  shade.hidden = !(globe && lightShading.checked);
  shadow.hidden = !(globe && lightShadow.checked);
  for (const el of [shade, shadow]) {
    el.style.setProperty("--x", `${f.cx}px`);
    el.style.setProperty("--y", `${f.cy}px`);
    el.style.setProperty("--r", `${f.r}px`);
  }
}
// The outline: the sphere's rim, or the map's edge, a hairline; or the
// globe's lit rim (see drawRim). On its own canvas, drawn again only when
// it changes (the frame moved or zoomed, the window resized, the projection,
// the rim or the ink changed), not as the sphere turns inside it: the lit
// rim's many strokes are slow to paint at every frame.
let outlineAs = "";
function drawOutline(f, W, H, dpr) {
  const lit = projection.value === "globe" && lightRim.checked;
  const ink = getComputedStyle(document.body).getPropertyValue(lit ? "--ink" : "--ink-2");
  const key = [lit, projName(), f.cx, f.cy, f.r, f.frame, W, H, dpr, ink].join();
  if (key === outlineAs) return;
  outlineAs = key;
  const c = outlineCtx;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, W, H);
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (lit) drawRim(c, f, ink);
  else {
    c.strokeStyle = ink;
    hairline(c, 0.5, 1);
    c.beginPath();
    proj().outline(c, f.cx, f.cy, f.frame);
    c.stroke();
  }
}
// The lit rim, as Giant Shoulders' (render/surface.js): a fine edge where the
// outline faces the light, with a soft glow a little way inside it (rings
// at GLOW's depths, in pixels on a globe of 360, each its share of the
// edge's strength), both fading to almost nothing opposite: light caught on
// a curved surface rather than a line round a disc. A stroke thinner than a
// device pixel is drawn one pixel wide and fainter by as much, as sub-pixel
// lines break into dots.
const RIM = { width: 0.4, alpha: 0.85 }, RIM_MIN = { width: 0.3, alpha: 0.06 };
const GLOW = [[1, 0.22], [2.5, 0.12], [4.5, 0.07], [7.5, 0.04], [12, 0.02]];
const RIM_LIGHT = Math.atan2(0.28 - 0.5, 0.33 - 0.5), RIM_SEGMENTS = 180;
// (how squarely the outline faces the light at angle a: 1 facing it, 0
// opposite; squared, so that most of the rim stays quiet)
const litAt = (a) => ((1 + Math.cos(a - RIM_LIGHT)) / 2) ** 2;
// (into `c`, in `ink`)
function drawRim(c, f, ink) {
  const g = Math.min(2, Math.max(0.6, f.r / 360)), step = (2 * Math.PI) / RIM_SEGMENTS;
  const ring = (r, style) => {
    for (let i = 0; i < RIM_SEGMENTS; i++) {
      const a = i * step, { width, alpha } = style(litAt(a + step / 2));
      hairline(c, width, alpha);
      c.beginPath();
      c.arc(f.cx, f.cy, r, a, a + step + 0.002);
      c.stroke();
    }
  };
  c.save();
  c.strokeStyle = ink;
  c.lineCap = "butt";
  for (let i = GLOW.length - 1; i >= 0; i--) {
    const [depth, part] = GLOW[i];
    const inner = i + 1 < GLOW.length ? GLOW[i + 1][0] : depth * 1.5, outer = i > 0 ? GLOW[i - 1][0] : 0;
    const width = (g * (inner - outer)) / 2;
    ring(f.r - g * depth, (t) => ({ width, alpha: RIM.alpha * part * t }));
  }
  ring(f.r, (t) => ({ width: RIM_MIN.width + (RIM.width - RIM_MIN.width) * t, alpha: RIM_MIN.alpha + (RIM.alpha - RIM_MIN.alpha) * t }));
  c.restore();
}
// The cut and its labels made again by cut.worker.js whenever the view has
// moved, from the species in view as the worker projects them for the view
// as last drawn, one cut at a time: as soon
// as one comes back, the next is asked for if the view has moved since, so
// that the labels follow a turning globe as fast as the worker cuts. The
// labels are points of the sphere, so a cut a frame or two old still sits
// right.
const cutter = new Worker(new URL("./cut.worker.js", import.meta.url), { type: "module" });
cutter.postMessage({ type: "tree", parent, level, GENUS, umapRows, ux, uy, uz, children, synonyms: data.n_synonyms, speciesCounts: data.n_species });
let cutView = "", cutting = false, cutId = 0;
// (cuts asked for before this one were made of another layout: dropped)
let cutFrom = 0;
const viewKey = () => [view.lon, view.lat, view.zoom, projection.value, globePerspective.checked, farOn(),
  innerWidth, innerHeight, labelRank(), speciesBy(), spaceLabels.checked, labelType.gap, labelType.small, labelType.large, groupsVersion].join();
function recut(force = false) {
  const key = viewKey();
  if (!showLabels.checked || !names || cutting || (key === cutView && !force)) return;
  cutView = key;
  cutting = true;
  cutter.postMessage({ type: "cut", id: ++cutId, view: frame(), projection: projName(),
    zoom: view.zoom, rank: labelRank(), speciesBy: speciesBy(), spaceLabels: spaceLabels.checked });
}
cutter.onmessage = ({ data }) => {
  cutting = false;
  if (data.id < cutFrom) { redraw(); return; }   // (the drawing asks for the next)
  labels = data.labels;
  redraw();
};
// drawn and cut at once (a change of what the cut is made of)
function recutNow() {
  draw();
  recut(true);
}
let pending = false;
const redraw = () => { if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; draw(); }); } };

// (whether a point of the window is inside the frame)
function inside(x, y) {
  const { cx, cy, frame: f } = frame(), dx = x - cx, dy = y - cy;
  return proj().within(dx, dy, f);
}
// Zooming about the pointer: the point of the sphere under it before stays
// under it after, the sphere turned to bring it there (as a drag does);
// off the sphere, about the centre.
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  stopFlight();
  const zoom = Math.min(MAX_ZOOM, Math.max(1, view.zoom * Math.exp(-e.deltaY * 0.002)));
  if (zoom === view.zoom) return;
  const on = inside(e.clientX, e.clientY) && underPointer(e.clientX, e.clientY), grip = [0, 0, 0];
  if (on) unturn(view, on[0], on[1], on[2], grip);
  view.zoom = zoom;
  const t = on && underPointer(e.clientX, e.clientY);
  if (t) { const next = viewBringing(grip, t); view.lon = next.lon; view.lat = next.lat; }
  moved();
  redraw();
}, { passive: false });
// Dragging keeps the point grabbed under the pointer, in any projection: the
// point of the sphere under the pointer when it went down (`grip`), and at
// each move the view (lon, lat) that brings it under the pointer again (see
// viewBringing). Past the map's edge the pointer is taken back along its line
// from the centre to the last point on the map.
function underPointer(x, y) {
  const p = proj(), { r, cx, cy } = frame(), out = [0, 0, 0];
  let X = (x - cx) / r, Y = (y - cy) / r;
  if (p.invert(X, Y, out)) return out;
  let lo = 0, hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (p.invert(X * mid, Y * mid, out)) lo = mid; else hi = mid;
  }
  return p.invert(X * lo, Y * lo, out) ? out : null;
}
// The view that turns the sphere's point `g` to `t` (in the viewer's axes,
// see turn): its turn about the axis sets t's y, its tilt the rest. Of the two
// turns that do, the one nearer the view now; none where t's y is beyond g's
// reach (it then goes as far as it can).
function viewBringing(g, t) {
  const rho = Math.hypot(g[0], g[1]), phi = Math.atan2(g[1], g[0]);
  const s = Math.asin(Math.max(-1, Math.min(1, rho > 1e-9 ? t[1] / rho : 0)));
  let best = null;
  for (const d of [s, Math.PI - s]) {
    let lon = phi - d;
    lon += 2 * Math.PI * Math.round((view.lon - lon) / (2 * Math.PI));
    const a = rho * Math.cos(d);
    let lat = Math.atan2(g[2], a) - Math.atan2(t[2], t[0]);
    lat += 2 * Math.PI * Math.round((view.lat - lat) / (2 * Math.PI));
    const cost = Math.abs(lon - view.lon) + Math.abs(lat - view.lat);
    if (!best || cost < best.cost) best = { lon, lat, cost };
  }
  return best;
}
// Swiped and let go, the sphere keeps turning, slowing down (inertia): at the
// view's speed over the drag's last SWIPE_WINDOW ms, fading by e every
// GLIDE_TAU ms, until it is too slow to see; a new drag or a reset stops it.
const SWIPE_WINDOW = 80, GLIDE_TAU = 400, GLIDE_MIN = 1e-5;   // radians per ms
let drag = null, press = null, glide = 0;
const stopGlide = () => { cancelAnimationFrame(glide); glide = 0; stopFlight(); };
canvas.addEventListener("pointerdown", (e) => {
  if (!e.isPrimary || e.button !== 0 || drag) return;
  press = { id: e.pointerId, x: e.clientX, y: e.clientY };
  stopGlide();
  if (!inside(e.clientX, e.clientY)) return;
  const t = underPointer(e.clientX, e.clientY);
  if (!t) return;
  const grip = [0, 0, 0];
  unturn(view, t[0], t[1], t[2], grip);
  drag = { id: e.pointerId, grip, trail: [{ t: e.timeStamp, lon: view.lon, lat: view.lat }] };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", (e) => {
  if (press?.id === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4) press = null;
  if (drag?.id !== e.pointerId) return;
  const t = underPointer(e.clientX, e.clientY);
  if (!t) return;
  const next = viewBringing(drag.grip, t);
  view.lon = next.lon; view.lat = next.lat;
  moved();
  drag.trail.push({ t: e.timeStamp, lon: view.lon, lat: view.lat });
  while (drag.trail.length > 2 && e.timeStamp - drag.trail[0].t > SWIPE_WINDOW) drag.trail.shift();
  redraw();
});
canvas.addEventListener("pointerup", (e) => {
  if (drag?.id !== e.pointerId) return;
  const trail = drag.trail, first = trail[0], last = trail[trail.length - 1];
  drag = null;
  const dt = last.t - first.t;
  // (a pointer held still before letting go throws nothing)
  if (dt <= 0 || e.timeStamp - last.t > SWIPE_WINDOW) return;
  let vLon = (last.lon - first.lon) / dt, vLat = (last.lat - first.lat) / dt, then = performance.now();
  const step = (now) => {
    const ms = Math.min(50, now - then), fade = Math.exp(-ms / GLIDE_TAU);
    then = now;
    // the distance covered in `ms` as the speed fades over it
    view.lon += vLon * GLIDE_TAU * (1 - fade); view.lat += vLat * GLIDE_TAU * (1 - fade);
    vLon *= fade; vLat *= fade;
    moved();
    draw();
    glide = Math.hypot(vLon, vLat) > GLIDE_MIN ? requestAnimationFrame(step) : 0;
  };
  glide = requestAnimationFrame(step);
});
function cancelPress(e) {
  if (drag?.id === e.pointerId) drag = null;
  if (press?.id === e.pointerId) press = null;
}
canvas.addEventListener("pointercancel", cancelPress);
canvas.addEventListener("lostpointercapture", (e) => {
  // Normal release has already ended the drag. Its click still follows.
  if (drag?.id === e.pointerId) cancelPress(e);
});
canvas.addEventListener("dblclick", () => { stopGlide(); Object.assign(view, { lon: 0, lat: 0, zoom: 1 }); redraw(); keepSettings(); });
addEventListener("resize", redraw);
projectionField.addEventListener("change", redraw);
// the species, the labels and the elevation lines, each shown or hidden by
// its checkbox (the
// species in view still cut, and labeled, when hidden)
const showDots = document.getElementById("show-dots"), showLabels = document.getElementById("show-labels");
const showElevation = document.getElementById("show-elevation");
document.getElementById("show").addEventListener("change", redraw);
// the globe's: in perspective, its far side shown, its names lettered on it;
// greyed out on the map
const globeField = document.getElementById("globe-options");
const globePerspective = document.getElementById("globe-perspective"), globeFar = document.getElementById("globe-far");
const globeCurved = document.getElementById("globe-curved"), globeForeshorten = document.getElementById("globe-foreshorten");
const globeLineDepth = document.getElementById("globe-line-depth");
// and its light: shading, a lit rim, a cast shadow
const lightField = document.getElementById("globe-light");
const lightShading = document.getElementById("light-shading"), lightRim = document.getElementById("light-rim");
const lightShadow = document.getElementById("light-shadow");
const greyGlobe = () => {
  const off = projection.value !== "globe";
  for (const field of [globeField, lightField]) {
    field.disabled = off;
    for (const row of field.querySelectorAll(".control")) row.classList.toggle("off", off);
  }
};
projectionField.addEventListener("change", greyGlobe);
globeField.addEventListener("change", (e) => ([globePerspective, globeFar].includes(e.target) ? recutNow() : redraw()));
lightField.addEventListener("change", redraw);
// The projection, the checkboxes, the labels' type, the elevation's
// settings and the view (where it last stopped): their defaults from settings.json, which the dev
// server writes as they change (vite.config.js: POST /settings/globe),
// so that they are kept with the page and published with it; over them,
// what this browser kept (localStorage, "globe:settings"), for a
// visitor's own. Left as they are where neither is there.
const SETTINGS = "globe:settings", boxes = { dots: showDots, labels: showLabels, elevation: showElevation,
  perspective: globePerspective, farSide: globeFar, curved: globeCurved, foreshortened: globeForeshorten,
  lineDepth: globeLineDepth, spaceLabels,
  shading: lightShading, rim: lightRim, shadow: lightShadow };
// (a panel's inputs set from kept values, those it has)
function restoreInputs(inputs, values) {
  for (const el of inputs) {
    const v = values?.[el.name];
    if (v === undefined) continue;
    if (el.type === "checkbox") el.checked = Boolean(v);
    else if (el.type === "radio") el.checked = el.value === v;
    else el.value = v;
  }
}
const saved = (await readDefaults(new URL("settings.json", import.meta.url))) ?? {};
try {
  let own = {};
  try { own = JSON.parse(localStorage.getItem(SETTINGS) ?? "{}"); } catch { /* no storage */ }
  const kept = { ...saved, ...own, type: { ...saved.type, ...own.type }, lines: { ...saved.lines, ...own.lines } };
  const radio = projectionField.querySelector(`input[value="${kept.projection}"]`);
  if (radio) radio.checked = true;
  readProjection();
  const scheme = coloringField.querySelector(`input[value="${kept.colors}"]`);
  if (scheme) scheme.checked = true;
  for (const [key, box] of Object.entries(boxes)) if (typeof kept[key] === "boolean") box.checked = kept[key];
  if (["species", "genus"].includes(kept.labelRank)) restoreInputs(labelRankInputs, kept);
  restoreInputs(typeInputs, kept.type);
  restoreInputs(linesInputs, kept.lines);
  if (Array.isArray(kept.hiddenGroups)) {
    for (const name of kept.hiddenGroups) if (inf.groups.includes(name)) hiddenGroups.add(inf.groups.indexOf(name));
    if (hiddenGroups.size >= inf.groups.length) hiddenGroups.clear();
  }
  const { lon, lat, zoom } = kept.view ?? {};
  if ([lon, lat, zoom].every(Number.isFinite)) Object.assign(view, { lon, lat, zoom: Math.min(MAX_ZOOM, Math.max(1, zoom)) });
} catch { /* nothing kept, or no storage */ }
const saveDefaults = defaultsSaver("/settings/globe");
const keepSettings = () => {
  const kept = { projection: projection.value, colors: coloring.value, labelRank: labelRank(), type: { ...labelType }, lines: { ...lines },
    hiddenGroups: [...hiddenGroups].map((g) => inf.groups[g]),
    view: { lon: +view.lon.toFixed(4), lat: +view.lat.toFixed(4), zoom: +view.zoom.toFixed(3) } };
  for (const [key, box] of Object.entries(boxes)) kept[key] = box.checked;
  try { localStorage.setItem(SETTINGS, JSON.stringify(kept)); } catch { /* no storage */ }
  // and to settings.json (see defaultsSaver)
  saveDefaults(kept);
};
projectionField.addEventListener("change", keepSettings);
// a change of colors: the species colored again, the legend with them
coloringField.addEventListener("change", () => { colors = speciesColors(); showLegend(); nameGroups(); redraw(); keepSettings(); });
document.getElementById("show").addEventListener("change", keepSettings);
globeField.addEventListener("change", keepSettings);
lightField.addEventListener("change", keepSettings);
greyGlobe();
// ("species by" greyed while the labels name genera)
const speciesByInputs = typeInputs.filter((input) => input.name === "speciesBy");
const greySpeciesBy = () => {
  const off = labelRank() !== "species";
  for (const input of speciesByInputs) input.disabled = off;
  speciesByInputs[0].closest(".control").classList.toggle("off", off);
};
greySpeciesBy();
gapSlider.disabled = !spaceLabels.checked;
spaceLabels.addEventListener("change", () => {
  gapSlider.disabled = !spaceLabels.checked;
  cutFrom = cutId + 1;
  cutView = "";
  keepSettings();
  redraw();
});
readType();
// the groups and the elevation as kept
applyGroups();
readLines();
remake();
// a change of the elevation's settings drawn at once (once a frame at most)
let relevel = 0;
linesField.addEventListener("input", () => {
  readLines();
  keepSettings();
  cancelAnimationFrame(relevel);
  relevel = requestAnimationFrame(() => { remake(); redraw(); });
});
loadType();
// (what this browser has, written to settings.json at once)
keepSettings();
// Draw type changes immediately and again once a new font has loaded.
const onType = (e) => {
  readType();
  typeVersion++;
  keepSettings();
  if (e.target.name === "font" || e.target.name === "weight") loadType();
  if (e.target.name === "speciesBy") updateLabelFootprints();
  redraw();
};
for (const input of typeInputs) {
  input.addEventListener("input", onType);
  if (input.type === "range" && input.name !== "weight") input.addEventListener("change", () => {
    updateLabelFootprints();
    redraw();
  });
}
for (const input of labelRankInputs) input.addEventListener("change", () => { greySpeciesBy(); keepSettings(); recutNow(); });
// Search and selection, as the tree's (../shared/search.js, ../shared/inspector.js).
// The search, the panel on the right, lists as one types the taxa whose
// names match, or the one of a whole WFO ID (see findTaxa; those with no
// species on the sphere greyed, not to be picked); the arrow keys move
// between them, Enter or a click picks one. A taxon picked, or clicked on the
// sphere (a label, its taxon; else the species nearest the pointer, within
// PICK px), is selected: its name is held in the field and its details appear below (see
// selectedLines). Picked in the search, or with the crosshair, the view
// flies to it (see flyTo). The cross, Escape, or a click on nothing,
// unselects; "/" goes to the field.
const PICK = 6;
// Each row's clade's end, the row after its last: the rows are in tree
// order, parents first, so that a clade's rows are one run, and its species
// one run of umapRows (see speciesFrom).
const cladeEnd = new Int32Array(inf.count);
for (let i = 0; i < inf.count; i++) cladeEnd[i] = i + 1;
for (let i = inf.count - 1; i > 0; i--) if (cladeEnd[i] > cladeEnd[parent[i]]) cladeEnd[parent[i]] = cladeEnd[i];
// (the first place in umapRows of a row at or after r)
function speciesFrom(r) {
  let lo = 0, hi = n;
  while (lo < hi) { const m = (lo + hi) >> 1; if (umapRows[m] < r) lo = m + 1; else hi = m; }
  return lo;
}
// A taxon as selected or pointed at: { x, its row; lo, hi: its species'
// places in umapRows, those of its species for a taxon below one }.
function taxonOf(x) {
  const s = globeAnchor(data, x, SPECIES);
  if (s < 0) return { x, lo: 0, hi: 0 };
  return { x, lo: speciesFrom(s), hi: speciesFrom(cladeEnd[s]) };
}
// What is selected: shown in its panel (see showSelected) and flown to,
// the rest of the view left as it is: nothing dimmed, every label kept.
let selected = null;
// (the labels drawn on the near side, [box, row] each, for clicking them)
let labelHits = [];
const labelAt = (x, y) => labelHits.find(([b]) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3])?.[1] ?? -1;
// (the species nearest the point of the sphere under (x, y), as its row,
// within PICK px of it on the screen; -1: none)
function speciesAt(x, y) {
  const t = inside(x, y) && underPointer(x, y);
  if (!t) return -1;
  const g = [0, 0, 0];
  unturn(view, t[0], t[1], t[2], g);
  let best = -1, most = -2;
  for (let k = 0; k < n; k++) {
    if (!shows(k)) continue;
    const d = ux[k] * g[0] + uy[k] * g[1] + uz[k] * g[2];
    if (d > most) [best, most] = [k, d];
  }
  const at = best >= 0 && projectOne(frame(), ux[best], uy[best], uz[best]);
  return at && Math.hypot(at[0] - x, at[1] - y) <= PICK ? umapRows[best] : -1;
}
function select(x, fly = false) {
  selected = x === null || x < 0 ? null : taxonOf(x);
  keepTaxon(selected && field(selected.x, 1));
  search.endTyping();
  showSelected();
  redraw();
  if (fly && selected) flyTo(selected);
}
// A click, not a drag, selects what is under the pointer (a double-click,
// which turns the view back, selects it too)
canvas.addEventListener("click", (e) => {
  if (!press || (e.pointerId !== undefined && e.pointerId !== press.id)) return;
  const distance = Math.hypot(e.clientX - press.x, e.clientY - press.y);
  press = null;
  if (distance > 4) return;
  const x = showLabels.checked ? labelAt(e.clientX, e.clientY) : -1;
  select(x >= 0 || !showDots.checked ? x : speciesAt(e.clientX, e.clientY));
});
// Flying to what is selected: over FLY_TIME, slow at both ends, the sphere
// turned to face its species' mean direction (of the two views that do, the
// one nearer the view now, as dragging chooses), zoomed so that 90% of them,
// by their angle from it, fill FLY_FIT of the window's smaller side (no
// further than FLY_ZOOM); the zoom going out and back in on the way when the
// way is long. Dragging, the wheel or a double-click stops it.
const FLY_TIME = 900, FLY_FIT = 0.6, FLY_ZOOM = 128;
let flight = 0;
function stopFlight() { cancelAnimationFrame(flight); flight = 0; }
function flyTo({ lo, hi }) {
  if (hi <= lo) return;
  stopGlide();
  let mx = 0, my = 0, mz = 0, some = 0;
  for (let k = lo; k < hi; k++) if (shows(k)) { mx += ux[k]; my += uy[k]; mz += uz[k]; some++; }
  if (!some) return;
  const len = Math.hypot(mx, my, mz) || 1;
  [mx, my, mz] = [mx / len, my / len, mz / len];
  const every = Math.max(1, Math.floor((hi - lo) / 4096)), angles = [];
  for (let k = lo; k < hi; k += every) if (shows(k)) angles.push(Math.acos(Math.max(-1, Math.min(1, ux[k] * mx + uy[k] * my + uz[k] * mz))));
  angles.sort((a, b) => a - b);
  const spread = Math.max(1e-3, angles[Math.floor(0.9 * (angles.length - 1))] ?? 0);
  const p = proj(), side = frameSide(p);
  const extent = p.flat ? spread : Math.sin(Math.min(Math.PI / 2, spread));
  const zoom = Math.min(FLY_ZOOM, Math.max(1, (FLY_FIT * Math.min(innerWidth, innerHeight)) / 2 / (extent * p.scale(side) * p.centre)));
  const lon0 = Math.atan2(my, mx), lat0 = Math.asin(mz);
  let to = null;
  for (const [lon, lat] of [[lon0, lat0], [lon0 + Math.PI, Math.PI - lat0]]) {
    const L = lon + TURN * Math.round((view.lon - lon) / TURN), T = lat + TURN * Math.round((view.lat - lat) / TURN);
    const cost = Math.abs(L - view.lon) + Math.abs(T - view.lat);
    if (!to || cost < to.cost) to = { lon: L, lat: T, cost };
  }
  // (how far it goes, as an angle: out to a zoom that shows that much, and back)
  const eye = [0, 0, 0];
  unturn(view, 1, 0, 0, eye);
  const way = Math.acos(Math.max(-1, Math.min(1, eye[0] * mx + eye[1] * my + eye[2] * mz)));
  const from = { ...view }, out = Math.log(Math.max(1, Math.min(from.zoom, zoom, 1 / Math.max(way, 1e-3)))), start = performance.now();
  const ease = (e) => (1 - Math.cos(Math.PI * e)) / 2;
  const step = (now) => {
    const e = Math.min(1, (now - start) / FLY_TIME), q = ease(e), w = Math.sin(Math.PI * e);
    const straight = Math.log(from.zoom) + (Math.log(zoom) - Math.log(from.zoom)) * q;
    view.lon = from.lon + (to.lon - from.lon) * q;
    view.lat = from.lat + (to.lat - from.lat) * q;
    view.zoom = Math.exp((1 - w) * straight + w * Math.min(straight, out));
    moved();
    draw();
    flight = e < 1 ? requestAnimationFrame(step) : 0;
  };
  flight = requestAnimationFrame(step);
}
// What the inspector says of taxon x (see inspectorCells), as the
// tree's: its rank, its species on the sphere, its name's citation
// (authorship, IPNI ID, where it was published) and its WFO ID, linked;
// then its branch, a line per rank from the root out, each taxon linked,
// to select it and fly there, then it; then where its species live, their
// biomes and their continents, each a bar of its share (see traitLines).
function selectedLines(x) {
  const lines = [];
  lines.push(["rank", inf.ranks[level[x]], ""]);
  if (level[x] < SPECIES) lines.push(["species", num(selected.hi - selected.lo), ""]);
  lines.push(...citationLines(x), ...taxonLinks(x, "tree"));
  lines.push("Branch");
  const branch = [];
  for (let g = parent[x]; g >= 0; g = g > 0 ? parent[g] : -1) if (field(g, 0)) branch.push([inf.ranks[level[g]], field(g, 0), "", g]);
  branch.reverse().push([inf.ranks[level[x]], field(x, 0) || NONE, "self", null]);
  lines.push(...branch.map((line) => [...line, MAIN_RANKS.includes(line[0])]));
  lines.push("Biome", ...traitLines("biomes", [x]));
  lines.push("Continents", ...traitLines("continents", [x]));
  return lines;
}
const locate = document.getElementById("locate");
const inspector = document.getElementById("inspector"), inspectorLines = document.getElementById("inspector-lines");
// (a taxon with no species on the sphere, none under it: listed greyed)
const outOf = (x) => (globeAnchor(data, x, SPECIES) < 0 || hiddenGroups.has(data.group[x]) ? 1 : 0);
// (picked, selected and flown to)
const search = searchField({
  outOf, outWhy: (x) => (hiddenGroups.has(data.group[x]) ? "its major group is hidden" : "no species of it on the sphere"),
  held: () => (selected ? field(selected.x, 0) : ""), hint: () => "",
  hasSelected: () => Boolean(selected), onPick: (x) => select(x, true), unselect: () => select(null),
});
search.list.addEventListener("click", (e) => {
  const row = e.target.closest?.("li[data-x]");
  if (row) search.pick(Number(row.dataset.x));
});
// The field, and under it all of what is selected.
function showSelected() {
  search.show();
  locate.disabled = !(selected?.hi > selected?.lo);
  inspector.hidden = !selected;
  inspectorLines.replaceChildren(...(selected ? inspectorCells(selectedLines(selected.x)) : []));
}
// (the branch's taxa, linked: selected, and flown to)
inspectorLines.addEventListener("click", (e) => {
  const row = e.target.closest?.("[data-x]");
  if (!row) return;
  e.preventDefault();
  select(Number(row.dataset.x), true);
});
locate.addEventListener("click", () => selected && flyTo(selected));
// (Escape, out of the field, unselects; in it, see searchField)
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && document.activeElement?.id !== "search-input") select(null);
});
// The layout menu, while developing, when the UMAP sweep has left layouts in
// data/sweep/ (scripts/umap_sweep.sh; the dev server lists them at
// /data/sweep/): each its tag, and under the menu how well it keeps the
// taxonomy (data/landscape_umap.py: quality), its parameters in a tooltip.
// Choosing one puts the species, the elevation and the cut where it has them,
// the view as it is, and the URL's ?umap= with it.
const layoutPanel = document.getElementById("layout-panel"), layoutField = document.getElementById("layout");
const layoutChosen = () => layoutField.querySelector("input:checked")?.value ?? "";
const layoutScore = document.getElementById("layout-score");
let sweep = [], layoutLoad = 0;
const share = (v) => `${Math.round(v * 100)}%`;
function showScore() {
  const run = sweep.find((r) => r.tag === layoutChosen()), q = run?.quality;
  layoutScore.textContent = q ? `near kin: genus ${share(q.same_genus)}, family ${share(q.same_family)}, `
    + `order ${share(q.same_order)}; family radius ${q.spread_family}°` : "";
  layoutScore.title = run ? Object.entries(run.params).map(([k, v]) => `${k} ${v}`).join("\n") : "";
}
// (the page's own, web_landscape.bin, ticked as the sweep's layout it is a
// copy of: the dev server says which; the menu hidden unless the URL has
// ?umap, even empty: /globe/?umap=)
if (DEV && new URLSearchParams(location.search).has("umap")) fetch("/data/sweep/").then((r) => (r.ok ? r.json() : [])).catch(() => []).then((list) => {
  if (!Array.isArray(list) || !list.length) return;
  sweep = list;
  const choice = (run) => {
    const label = document.createElement("label");
    label.append(Object.assign(document.createElement("input"), { type: "radio", name: "layout", value: run.tag,
      checked: layoutTag ? run.tag === layoutTag : run.page }), run.tag);
    return label;
  };
  layoutField.replaceChildren(...list.map(choice));
  layoutPanel.hidden = false;
  showScore();
});
layoutField.addEventListener("change", async () => {
  const tag = layoutChosen(), id = ++layoutLoad;
  showScore();
  const xy = await fetchLayout(tag);
  if (id !== layoutLoad) return;   // another chosen since
  if (!xy) {
    layoutScore.textContent = `${tag}.bin is missing or from another export`;
    return;
  }
  layoutTag = tag;
  setLayout(xy);
  const url = new URL(location.href);
  url.searchParams.set("umap", tag);
  history.replaceState(null, "", url);
  setTitle(tag);
  recutNow();
});
// (another layout: the species where it has them, the elevation made again,
// the worker told; the names of the last layout gone with it, each shown
// keeping its point, which this layout has elsewhere, and any cut of it on
// its way)
function setLayout(xy) {
  placeSpecies(xy);
  points.places();
  remake(true);
  cutter.postMessage({ type: "places", ux, uy, uz });
  shown.clear();
  labels = null;
  cutFrom = cutId + 1;
  cutView = "";
}
// The groups' panel: one checkbox per major group, ticked while shown, the
// last one ticked staying ticked; each name in its group's color while the
// groups color the species (see colorOfSpecies). Changing one shows or hides
// its species (see `visible`): drawn, cut, and the elevation made again
// without them; the count over the drawing, "N of M species" while any are
// hidden.
const groupBoxes = document.getElementById("group-boxes"), countEl = document.getElementById("count");
const boxesOfGroups = inf.groups.map((name, g) => {
  const label = document.createElement("label"), box = Object.assign(document.createElement("input"), { type: "checkbox" });
  label.append(box, name);
  groupBoxes.append(label);
  box.addEventListener("change", () => {
    if (!box.checked && hiddenGroups.size === inf.groups.length - 1) { box.checked = true; return; }
    hiddenGroups[box.checked ? "delete" : "add"](g);
    showGroups();
    keepSettings();
  });
  return { box, label, g };
});
// (the species shown, worked out, and the worker told)
function applyGroups() {
  visible = null;
  if (hiddenGroups.size) {
    visible = new Uint8Array(n);
    for (let k = 0; k < n; k++) if (!hiddenGroups.has(data.group[umapRows[k]])) visible[k] = 1;
  }
  groupsVersion++;
  cutter.postMessage({ type: "shown", visible });
}
// (the boxes ticked, their names colored, the species counted)
function nameGroups() {
  for (const { box, label, g } of boxesOfGroups) {
    box.checked = !hiddenGroups.has(g);
    label.style.color = coloring.value === "groups" && box.checked ? shownColor(groupColors[g]) : "";
  }
  let shown = n;
  if (visible) { shown = 0; for (let k = 0; k < n; k++) shown += visible[k]; }
  const fmt = new Intl.NumberFormat("en").format;
  countEl.textContent = shown === n ? `${fmt(n)} species` : `${fmt(shown)} of ${fmt(n)} species`;
}
function showGroups() {
  applyGroups();
  // Discard labels from the previous filter, including an outstanding worker reply.
  cutFrom = cutId + 1;
  labels = null;
  shown.clear();
  labelHits = [];
  if (selected && outOf(selected.x)) {
    stopFlight();
    select(null);
  }
  colors = speciesColors();
  nameGroups();
  remake(true);
  redraw();
}
// a first drawing to see what is in view, which asks for the first cut
colors = speciesColors();
showLegend();
nameGroups();
draw();
// (then the taxon the URL names, if any, selected and flown to)
loadNames().then(() => {
  prepareSearch();
  updateLabelFootprints();
  document.getElementById("search-input").disabled = false;
  const id = taxonInUrl(), x = rowOfId(id);
  if (x >= 0 && !outOf(x)) select(x, true);
  else if (id !== null) keepTaxon(null);
  showSelected();
  redraw();
}, () => search.namesUnavailable());
