// The labels, chosen off the page's thread, so that they can be chosen
// again while the globe turns without holding up its drawing: main.js sends
// the tree and the species' places on the sphere once ("tree"), each name's
// footprint ("footprints"), the species shown ("shown"), then, as the view
// moves, the view and its projection ("cut"). Names are spaced on the sphere,
// for each scale once (see refine), and those on the near side in view are
// sent back.

import { PROJECTIONS, projectAll } from "./projections.js";

let umapRows, genusOf, ux, uy, uz, n, children, synonyms, speciesCounts;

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
let visible = null, atlas = null, diameters;

// Choose labels on the whole sphere before projecting either side. Higher
// priority anchors reserve space even when they rotate out of the viewport.
function makeCandidates(rank, within, by) {
  const [lo, hi] = within;
  const indices = [];
  const genera = new Set();
  for (let i = lo; i < hi; i++) {
    if (visible && !visible[i]) continue;
    if (rank === "species") indices.push(i);
    else if (genusOf[umapRows[i]] >= 0) genera.add(genusOf[umapRows[i]]);
  }
  let candidates;
  if (rank === "genus") {
    candidates = Array.from(genera, key => ({ ...centers.get(key), until: 0 }));
    candidates.sort((a, b) => speciesCounts[b.key] - speciesCounts[a.key] || a.key - b.key);
  } else {
    // (a species by its children, or its synonyms, the other breaking ties)
    const [first, then] = by === "synonyms" ? [synonyms, children] : [children, synonyms];
    indices.sort((a, b) => first[umapRows[b]] - first[umapRows[a]]
      || then[umapRows[b]] - then[umapRows[a]] || a - b);
    candidates = indices.map(i => ({ key: umapRows[i], x: ux[i], y: uy[i], z: uz[i], until: 0 }));
  }

  return candidates;
}

// Each refinement keeps the preceding level as a prefix. New names fit
// around those landmarks, in taxonomic priority order. Remember prefix
// lengths so zooming out, or jumping directly to a scale, gives the same set.
// A name left out records the scale at which it would clear the names that
// blocked it (`until`, of the first found): it stays, so the name is not
// tried again before then.
function refine(atlas) {
  const tier = atlas.ends.length;
  const scale = atlas.baseScale * 2 ** (tier / 2);
  const distance = atlas.maxDiameter / scale;
  const buckets = new Map();
  const stride = Math.ceil(2 / distance) + 3;
  const bucketKey = (x, y, z) => (x * stride + y) * stride + z;
  const cell = (label) => [
    Math.floor((label.x + 1) / distance), Math.floor((label.y + 1) / distance), Math.floor((label.z + 1) / distance),
  ];
  function add(label, [x, y, z]) {
    const key = bucketKey(x, y, z);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(label);
    else buckets.set(key, [label]);
  }
  // (whether `label` clears every name placed; if not, the scale at which it
  // would clear the first found in its way)
  function tryPlace(label) {
    const at = cell(label), [x, y, z] = at, d = diameters[label.key];
    const blocked = (neighbors) => {
      if (neighbors) for (const p of neighbors) {
        const need = (d + diameters[p.key]) / 2;
        const d2 = (p.x - label.x) ** 2 + (p.y - label.y) ** 2 + (p.z - label.z) ** 2;
        if (d2 * scale * scale < need * need) { label.until = need / Math.sqrt(d2); return true; }
      }
      return false;
    };
    // (its own cell first: what is in its way is most often there)
    if (blocked(buckets.get(bucketKey(x, y, z)))) return false;
    for (let i = x - 1; i <= x + 1; i++) {
      for (let j = y - 1; j <= y + 1; j++) {
        for (let k = z - 1; k <= z + 1; k++) {
          if ((i !== x || j !== y || k !== z) && blocked(buckets.get(bucketKey(i, j, k)))) return false;
        }
      }
    }
    add(label, at);
    return true;
  }
  for (const label of atlas.labels) add(label, cell(label));
  atlas.remaining = atlas.remaining.filter(label => {
    if (label.until > scale || !tryPlace(label)) return true;
    atlas.labels.push({ ...label, tier });
    return false;
  });
  atlas.ends.push(atlas.labels.length);
}

function projectedSet(labels) {
  return {
    labels, x: labels.map(l => l.x), y: labels.map(l => l.y), z: labels.map(l => l.z),
    front: new Uint8Array(labels.length),
  };
}
onmessage = ({ data: m }) => {
  if (m.type === "tree") {
    const { parent, level, GENUS } = m;
    ({ umapRows, children, synonyms, speciesCounts } = m);
    n = umapRows.length;
    // Parents precede their children, including any ranks between genus and species.
    genusOf = new Int32Array(parent.length).fill(-1);
    for (let i = 1; i < parent.length; i++) {
      genusOf[i] = level[i] === GENUS ? i : genusOf[parent[i]];
    }
  }
  // each name's footprint, in CSS pixels at scale 1 (see main.js:
  // updateLabelFootprints)
  if (m.type === "footprints") {
    diameters = m.diameters;
    atlas = null;
    return;
  }
  // the species shown (1 each, null: all), as the groups' panel has them
  if (m.type === "shown") {
    visible = m.visible;
    atlas = null;
    return;
  }
  // the species' places: with the tree, and alone when the layout changes
  if (m.type === "tree" || m.type === "places") {
    ({ ux, uy, uz } = m);
    centers = genusCenters();
    atlas = null;
    return;
  }
  const within = m.within ?? [0, n];
  const spaced = m.spaceLabels !== false;
  const scale = Math.max(1, m.view.r * PROJECTIONS[m.projection].centre);
  // Start the priority pass at the actual overview. Building from a tiny
  // imaginary globe lets short, low-ranked names claim space too early.
  const baseScale = Math.max(1, Math.round(scale / m.zoom));
  const key = [m.rank, m.speciesBy, ...within, spaced, baseScale].join();
  if (atlas?.key !== key) {
    const remaining = makeCandidates(m.rank, within, m.speciesBy);
    const maxDiameter = spaced ? remaining.reduce((max, l) => Math.max(max, diameters[l.key]), 1) : 0;
    atlas = { key, labels: [], ends: [], remaining, maxDiameter, baseScale };
  }
  // Each half-octave roughly doubles the available surface area in pixels.
  const tier = Math.max(0, Math.floor(2 * Math.log2(m.zoom)));
  if (atlas.tier !== tier) {
    if (spaced) {
      while (atlas.ends.length <= tier) refine(atlas);
      atlas.projected = projectedSet(atlas.labels.slice(0, atlas.ends[tier]));
    } else {
      // Grow a prefix of the taxonomic priority list with the surface area.
      // Even coincident anchors can appear together.
      const count = 4 * 2 ** Math.max(0, Math.floor(2 * Math.log2(scale / 32)));
      const labels = atlas.remaining.slice(0, count).map(label => ({ ...label, tier: 0 }));
      atlas.projected = projectedSet(labels);
    }
    atlas.tier = tier;
  }
  const set = atlas.projected;
  projectAll(PROJECTIONS[m.projection], m.view, set.x, set.y, set.z, set.front, null);
  postMessage({ id: m.id, labels: set.labels.filter((_, i) => set.front[i]) });
};
