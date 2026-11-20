// The labels' cut, off the page's thread, so that it can be made again
// while the globe turns without holding up its drawing: main.js sends the
// tree and the species' places on the sphere once ("tree"), then, as the
// view moves, the view and its projection ("cut"), from which this finds
// which species are in view on each side and where on the screen (see
// projections.js), and gets back each side's labels.

import { PROJECTIONS, projectAll } from "./projections.js";

let umapRows, genusOf, ux, uy, uz, n, children;

// Average all member directions once per layout, then project the mean
// back onto the sphere. Rotation and clipping only affect visibility.
function genusCenters() {
  const centers = new Map();
  for (let i = 0; i < n; i++) {
    const key = genusOf[umapRows[i]];
    if (key < 0) continue;
    let center = centers.get(key);
    if (!center) {
      center = { key, x: 0, y: 0, z: 0, first: i };
      centers.set(key, center);
    }
    center.x += ux[i];
    center.y += uy[i];
    center.z += uz[i];
  }
  for (const center of centers.values()) {
    const length = Math.hypot(center.x, center.y, center.z);
    if (length < 1e-8) {
      // Opposing directions cancel. Use a fixed member as the anchor.
      const i = center.first;
      center.x = ux[i]; center.y = uy[i]; center.z = uz[i];
    } else {
      center.x /= length; center.y /= length; center.z /= length;
    }
  }
  return centers;
}

let centers;
function genusLabels(mask) {
  const keys = new Set();
  for (let i = 0; i < n; i++) {
    if (mask[i] && genusOf[umapRows[i]] >= 0) keys.add(genusOf[umapRows[i]]);
  }
  return Array.from(keys, key => centers.get(key));
}

const GRID_LON = 72, GRID_Z = 36;
let cellLon, cellZ;
// In each cell, label the visible species with the most direct subdivisions.
// Ties go to the first species in row order.
function speciesLabels(mask, zoom) {
  const k = Math.min(16, 2 ** Math.floor(Math.log2(Math.max(1, zoom)))), lon = GRID_LON * k, zs = GRID_Z * k;
  const best = new Map();
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    const cell = Math.min(lon - 1, Math.floor(cellLon[i] * lon)) + lon * Math.min(zs - 1, Math.floor(cellZ[i] * zs));
    const b = best.get(cell);
    if (b === undefined || children[umapRows[i]] > children[umapRows[b]]) best.set(cell, i);
  }
  const out = [];
  for (const i of best.values()) out.push({ key: umapRows[i], x: ux[i], y: uy[i], z: uz[i] });
  return out;
}

// Which species are in view on each side, after applying the group filter.
let inFront, inBack, visible = null;
onmessage = ({ data: m }) => {
  if (m.type === "tree") {
    const { parent, level, GENUS } = m;
    ({ umapRows, children } = m);
    n = umapRows.length;
    // Parents precede their children, including any ranks between genus and species.
    genusOf = new Int32Array(parent.length).fill(-1);
    for (let i = 1; i < parent.length; i++) {
      genusOf[i] = level[i] === GENUS ? i : genusOf[parent[i]];
    }
  }
  // the species shown (1 each, null: all), as the groups' panel has them
  if (m.type === "shown") {
    visible = m.visible;
    return;
  }
  // the species' places: with the tree, and alone when the layout changes
  if (m.type === "tree" || m.type === "places") {
    ({ ux, uy, uz } = m);
    centers = genusCenters();
    cellLon = new Float32Array(n); cellZ = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      cellLon[i] = (Math.atan2(uy[i], ux[i]) + Math.PI) / (2 * Math.PI);
      cellZ[i] = (uz[i] + 1) / 2;
    }
    return;
  }
  if (inFront?.length !== n) {
    inFront = new Uint8Array(n); inBack = new Uint8Array(n);
  }
  projectAll(PROJECTIONS[m.projection], m.view, ux, uy, uz, inFront, m.far ? inBack : null);
  // (a taxon selected: its species alone, from `within[0]` to `within[1]`
  // in umapRows, so that the labels name what it holds)
  if (m.within) {
    const [lo, hi] = m.within;
    for (const mask of m.far ? [inFront, inBack] : [inFront]) { mask.fill(0, 0, lo); mask.fill(0, hi); }
  }
  // (the species of the groups hidden left out)
  if (visible) for (let k = 0; k < n; k++) if (!visible[k]) inFront[k] = inBack[k] = 0;
  const labelsFor = m.rank === "genus" ? genusLabels : speciesLabels;
  postMessage({ id: m.id, labels: labelsFor(inFront, m.zoom), backLabels: m.far ? labelsFor(inBack, m.zoom) : null });
};
