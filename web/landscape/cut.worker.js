// The labels' cut, off the page's thread, so that it can be made again
// while the globe turns without holding up its drawing: main.js sends the
// tree and the species' places on the sphere once ("tree"), then, as the
// view moves, the view and its projection ("cut"), from which this finds
// which species are in view on each side and where on the screen (see
// projections.js), and gets back each side's labels (see clusters).

import { PROJECTIONS, projectAll } from "./projections.js";

let count, parent, level, SPECIES, umapRows, ux, uy, uz, n, leaves, synonyms;

// Li & Abe's MDL tree cut (1998, "Generalizing case frames using a thesaurus
// and the MDL principle"), as in Giant Shoulders: of every cut of the tree
// into classes, the one describing the species in view most compactly, each
// class ½·log2|S| bits for its parameter plus −f·log2(f / (|S|·|C|)) for its
// species, f of them in view, |C| in all (so a taxon wholly in view stays
// one class, and one partly in view splits where its view's share differs).
// The species' places on the screen are described too, so that the cut
// follows what is seen, in any projection, and not only what is in view
// (which, the whole sphere in view, is the whole tree, cut at its root):
// each class in view a round Gaussian about its species' mean, three
// parameters more (the mean, the spread), and f·log2(v / δ²) bits for its
// species' places, v its variance along an axis, δ the labels' grain (about
// a label's size: no class is worth splitting into parts closer than that;
// see main.js's labelType). Exact in
// one bottom-up pass: each taxon keeps the cheaper of itself as one class or
// its children's best cuts. Rows are in tree order, parents first; species
// are the leaves. Of the species in `mask` (by place in umapRows): the class
// of each row (a row), for every species, in view or not, as an array.
// The cut kept steady as the view moves: a class of the last cut (`prev`)
// is STICKY of its parameters cheaper, so that it gives way only to a
// clearly better cut, rather than at every near tie.
const STICKY = 2;
function mdlCut(mask, sx, sy, grain, prev) {
  const N = count, f = new Float64Array(N), kids = new Float64Array(N), keep = new Uint8Array(N);
  const cutOf = new Int32Array(N).fill(-1);
  // per taxon, its species' places in view summed: x, y, x² + y²
  const X = new Float64Array(N), Y = new Float64Array(N), Q = new Float64Array(N);
  let S = 0;
  for (let k = 0; k < n; k++) {
    if (!mask[k]) continue;
    const i = umapRows[k];
    f[i] = 1; X[i] = sx[k]; Y[i] = sy[k]; Q[i] = sx[k] * sx[k] + sy[k] * sy[k]; S++;
  }
  for (let i = N - 1; i > 0; i--) {
    if (level[i] > SPECIES) continue;
    const p = parent[i];
    f[p] += f[i]; X[p] += X[i]; Y[p] += Y[i]; Q[p] += Q[i];
  }
  const param = 0.5 * Math.log2(Math.max(2, S)), d2 = grain ** 2, best = new Float64Array(N);
  for (let i = N - 1; i >= 0; i--) {
    if (level[i] > SPECIES || !leaves[i]) continue;
    let self = param;
    if (f[i]) {
      const mx = X[i] / f[i], my = Y[i] / f[i], v = Math.max(d2, (Q[i] / f[i] - mx * mx - my * my) / 2);
      self += 3 * param - f[i] * Math.log2(f[i] / (S * leaves[i])) + f[i] * Math.log2(v / d2);
    }
    if (f[i] && prev?.has(i)) self -= STICKY * param;
    const split = level[i] < SPECIES && kids[i] > 0 ? kids[i] : Infinity;
    keep[i] = self <= split ? 1 : 0;
    best[i] = Math.min(self, split);
    if (i > 0) kids[parent[i]] += best[i];
  }
  for (let i = 0; i < N; i++) {
    if (level[i] > SPECIES || !leaves[i]) continue;
    const up = i > 0 ? cutOf[parent[i]] : -1;
    cutOf[i] = up >= 0 ? up : keep[i] ? i : -1;
  }
  return cutOf;
}
// The labels: each class of the cut `cutOf` with species in `mask`, with its
// species' count (in view) and where to name it: on a grid fixed on the
// sphere, of cells of equal area (GRID_LON of longitude by GRID_Z of z,
// finer by twice at every doubling of the zoom, up to 16 times), the cell
// that holds most of its species in view, at their mean direction there (a
// taxon's mean can fall between its territories, or in another's). Fixed on
// the sphere, not the screen, so that a name stays where it is as the globe
// turns. Named once the names have loaded.
const GRID_LON = 72, GRID_Z = 36;
let cellLon, cellZ;   // each species' cell's place, from 0 to 1, along longitude and z
function clusters(mask, cutOf, zoom) {
  const k = Math.min(16, 2 ** Math.floor(Math.log2(Math.max(1, zoom)))), lon = GRID_LON * k, zs = GRID_Z * k, cells = lon * zs;
  const keyOf = new Int32Array(n), cellOf = new Int32Array(n), total = new Map(), inCell = new Map();
  for (let i = 0; i < n; i++) {
    const key = cutOf[umapRows[i]];
    if (!mask[i] || key < 0) { keyOf[i] = -1; continue; }
    const cell = Math.min(lon - 1, Math.floor(cellLon[i] * lon)) + lon * Math.min(zs - 1, Math.floor(cellZ[i] * zs));
    keyOf[i] = key; cellOf[i] = cell;
    total.set(key, (total.get(key) ?? 0) + 1);
    const kc = key * cells + cell;
    inCell.set(kc, (inCell.get(kc) ?? 0) + 1);
  }
  const best = new Map();
  for (const [kc, c] of inCell) {
    const key = Math.floor(kc / cells);
    if (!best.has(key) || c > best.get(key).c) best.set(key, { c, cell: kc % cells });
  }
  const at = new Map();
  for (let i = 0; i < n; i++) {
    const key = keyOf[i];
    if (key < 0 || cellOf[i] !== best.get(key).cell) continue;
    const a = at.get(key) ?? at.set(key, [0, 0, 0]).get(key);
    a[0] += ux[i]; a[1] += uy[i]; a[2] += uz[i];
  }
  const out = [];
  for (const [key, [x, y, z]] of at) {
    const len = Math.hypot(x, y, z) || 1;
    out.push({ key, x: x / len, y: y / len, z: z / len, count: total.get(key) });
  }
  return out.sort((a, b) => b.count - a.count);
}

// The labels when only species are named: of the species in `mask`, on the
// same grid as clusters', in each cell the one with the most synonyms (the
// best known, renamed most often), named at its own point; its count, for
// the order and the type's size, its synonyms + 1.
function speciesLabels(mask, zoom) {
  const k = Math.min(16, 2 ** Math.floor(Math.log2(Math.max(1, zoom)))), lon = GRID_LON * k, zs = GRID_Z * k;
  const best = new Map();
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    const cell = Math.min(lon - 1, Math.floor(cellLon[i] * lon)) + lon * Math.min(zs - 1, Math.floor(cellZ[i] * zs));
    const b = best.get(cell);
    if (b === undefined || synonyms[umapRows[i]] > synonyms[umapRows[b]]) best.set(cell, i);
  }
  const out = [];
  for (const i of best.values()) out.push({ key: umapRows[i], x: ux[i], y: uy[i], z: uz[i], count: synonyms[umapRows[i]] + 1 });
  return out.sort((a, b) => b.count - a.count);
}

// each side's last cut, its classes, for STICKY
const last = { front: null, back: null };
// which species are in view on the near side, which behind the globe, and
// where on the screen (CSS pixels), for the cut being made
let inFront, inBack, sx, sy, visible = null;
onmessage = ({ data: m }) => {
  if (m.type === "tree") {
    ({ count, parent, level, SPECIES, umapRows, synonyms } = m);
    n = umapRows.length;
    leaves = new Float64Array(count);
    for (const i of umapRows) leaves[i] = 1;
    for (let i = count - 1; i > 0; i--) if (level[i] <= SPECIES) leaves[parent[i]] += leaves[i];
  }
  // the species shown (1 each, null: all), as the groups' panel has them
  if (m.type === "shown") {
    visible = m.visible;
    last.front = last.back = null;
    return;
  }
  // the species' places: with the tree, and alone when the layout changes
  if (m.type === "tree" || m.type === "places") {
    ({ ux, uy, uz } = m);
    last.front = last.back = null;   // (a new layout: no cut of it yet to keep to)
    cellLon = new Float32Array(n); cellZ = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      cellLon[i] = (Math.atan2(uy[i], ux[i]) + Math.PI) / (2 * Math.PI);
      cellZ[i] = (uz[i] + 1) / 2;
    }
    return;
  }
  if (inFront?.length !== n) {
    inFront = new Uint8Array(n); inBack = new Uint8Array(n); sx = new Float32Array(n); sy = new Float32Array(n);
  }
  projectAll(PROJECTIONS[m.projection], m.view, ux, uy, uz, inFront, m.far ? inBack : null, sx, sy);
  // (a taxon selected: its species alone, from `within[0]` to `within[1]`
  // in umapRows, so that the labels name what it holds)
  if (m.within) {
    const [lo, hi] = m.within;
    for (const mask of m.far ? [inFront, inBack] : [inFront]) { mask.fill(0, 0, lo); mask.fill(0, hi); }
  }
  // (the species of the groups hidden left out)
  if (visible) for (let k = 0; k < n; k++) if (!visible[k]) inFront[k] = inBack[k] = 0;
  const side = (name) => {
    const mask = name === "front" ? inFront : m.far ? inBack : null;
    if (!mask) { last[name] = null; return null; }
    if (m.kind === "species") return speciesLabels(mask, m.zoom);
    const cutOf = mdlCut(mask, sx, sy, m.grain, last[name]), list = clusters(mask, cutOf, m.zoom);
    last[name] = new Set(list.map((l) => l.key));
    return list;
  };
  postMessage({ id: m.id, labels: side("front"), backLabels: side("back") });
};
