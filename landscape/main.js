// The landscape: the species alone, one point each, where
// data/landscape_umap.py put them with UMAP from the taxonomy alone, on a
// sphere, drawn as a globe or as a map in Mercator's projection (see
// PROJECTIONS). Zoom with the wheel, turn the sphere by dragging inside the
// frame, double-click to see it as it was.
// Colored and named by the taxa of Li & Abe's MDL tree cut of the species in
// view (see mdlCut), recut as the view settles: each taxon named where most
// of its species are (see clusters), the larger first, as many as fit
// without overlapping.

import { data, names, loadData, loadNames } from "../dendrogram/data.js";
import { ladderOrder } from "../dendrogram/tree.js";
import { OTHER_GREY, shown } from "../dendrogram/colors.js";

await loadData();
const { inf, parent, level } = data;
const SPECIES = inf.ranks.indexOf("species");
const species = ladderOrder(data).filter((i) => level[i] === SPECIES);
// UMAP's places, longitude and latitude in radians per species in row order,
// and the species' rows in that order
const umapRows = Uint32Array.from(species).sort();
const umapXY = await fetch(new URL("../data/web_landscape.bin", import.meta.url))
  .then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null)
  .then((buf) => (buf && buf.byteLength === umapRows.length * 8 ? new Float32Array(buf) : null));
if (!umapXY) {
  const message = "data/web_landscape.bin is missing or from another export: run data/landscape_umap.py";
  document.body.prepend(Object.assign(document.createElement("p"), { textContent: message }));
  throw new Error(message);
}

// Li & Abe's MDL tree cut (1998, "Generalizing case frames using a thesaurus
// and the MDL principle"), as in Giant Shoulders: of every cut of the tree
// into classes, the one describing the species in view most compactly, each
// class ½·log2|S| bits for its parameter plus −f·log2(f / (|S|·|C|)) for its
// species, f of them in view, |C| in all (so a taxon wholly in view stays
// one class, and one partly in view splits where its view's share differs).
// Exact in one bottom-up pass: each taxon keeps the cheaper of itself as one
// class or its children's best cuts. Rows are in tree order, parents first;
// species are the leaves. cutOf[i]: the class of row i (a row), for every
// species, in view or not.
const cutOf = new Int32Array(inf.count).fill(-1);
const leaves = new Float64Array(inf.count);
for (const i of species) leaves[i] = 1;
for (let i = inf.count - 1; i > 0; i--) if (level[i] <= SPECIES) leaves[parent[i]] += leaves[i];
function mdlCut() {
  const f = new Float64Array(inf.count), kids = new Float64Array(inf.count), keep = new Uint8Array(inf.count);
  let S = 0;
  for (let k = 0; k < n; k++) if (inView[k]) { f[umapRows[k]] = 1; S++; }
  for (let i = inf.count - 1; i > 0; i--) if (level[i] <= SPECIES) f[parent[i]] += f[i];
  const param = 0.5 * Math.log2(Math.max(2, S)), best = new Float64Array(inf.count);
  for (let i = inf.count - 1; i >= 0; i--) {
    if (level[i] > SPECIES || !leaves[i]) continue;
    const self = param + (f[i] ? -f[i] * Math.log2(f[i] / (S * leaves[i])) : 0);
    const split = level[i] < SPECIES && kids[i] > 0 ? kids[i] : Infinity;
    keep[i] = self <= split ? 1 : 0;
    best[i] = Math.min(self, split);
    if (i > 0) kids[parent[i]] += best[i];
  }
  for (let i = 0; i < inf.count; i++) {
    if (level[i] > SPECIES || !leaves[i]) continue;
    const up = i > 0 ? cutOf[parent[i]] : -1;
    cutOf[i] = up >= 0 ? up : keep[i] ? i : -1;
  }
}
// each row's place in the dendrogram's order, for hues that stay as the cut
// changes
const ladderPlace = new Uint32Array(inf.count);
ladderOrder(data).forEach((x, k) => { ladderPlace[x] = k; });
const rgbOf = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));

// Each species' color, as [r, g, b] at 3 × its row: its class's hue, by the
// class's place in the dendrogram's order (the golden angle apart, so
// neighbours differ), grey until the first cut.
function speciesColors() {
  const out = new Uint8Array(inf.count * 3), grey = rgbOf(shown(OTHER_GREY));
  const dark = document.documentElement.dataset.theme === "dark";
  for (const i of species) {
    out.set(cutOf[i] < 0 ? grey : hslRgb((ladderPlace[cutOf[i]] * 137.508) % 360, 0.55, dark ? 0.6 : 0.5), i * 3);
  }
  return out;
}
function hslRgb(h, s, l) {
  const f = (n) => {
    const k = (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

let colors, labels;
// Each species' place on the sphere, as a unit vector (x towards longitude 0
// on the equator, y towards 90° east, z towards the north pole).
const n = umapRows.length, ux = new Float32Array(n), uy = new Float32Array(n), uz = new Float32Array(n);
// which species the last drawing put in view (by place in umapRows), for the
// MDL cut
const inView = new Uint8Array(n);
for (let k = 0; k < n; k++) {
  const lon = umapXY[2 * k], lat = umapXY[2 * k + 1];
  ux[k] = Math.cos(lat) * Math.cos(lon); uy[k] = Math.cos(lat) * Math.sin(lon); uz[k] = Math.sin(lat);
}
// The projections, each drawing the species with `put(k, x, y, shade)` in
// device pixels, the sphere first turned by `lon` about its axis and then
// tilted by `lat` (radians), so that the point then at longitude and latitude
// 0 faces the viewer; drawn at radius `r` about (`cx`, `cy`) and only within
// the frame, `frame` from the centre (the frame stays put as the view zooms).
// Globe: orthographic, the near side only, darker towards the rim. Mercator:
// cut at the latitude that makes it square (±85.05°, as web maps are),
// `r` × 2π a side.
const MAX_LAT = 2 * Math.atan(Math.exp(Math.PI)) - Math.PI / 2;
function turned({ lon, lat }, each) {
  const cl = Math.cos(lon), sl = Math.sin(lon), cp = Math.cos(lat), sp = Math.sin(lat);
  for (let k = 0; k < n; k++) {
    const a = ux[k] * cl + uy[k] * sl;
    each(k, a * cp + uz[k] * sp, -ux[k] * sl + uy[k] * cl, -a * sp + uz[k] * cp);
  }
}
const PROJECTIONS = {
  globe(put, view) {
    const { r, cx, cy, frame } = view, f2 = frame * frame;
    turned(view, (k, x, y, z) => {
      if (x <= 0) return;
      const dx = r * y, dy = -r * z;
      if (dx * dx + dy * dy > f2) return;
      put(k, cx + dx, cy + dy, 0.35 + 0.65 * x);
    });
  },
  mercator(put, view) {
    const { r, cx, cy, frame } = view;
    turned(view, (k, x, y, z) => {
      const lat = Math.asin(Math.max(-1, Math.min(1, z)));
      if (Math.abs(lat) > MAX_LAT) return;
      const dx = r * Math.atan2(y, x), dy = -r * Math.log(Math.tan(Math.PI / 4 + lat / 2));
      if (Math.abs(dx) > frame || Math.abs(dy) > frame) return;
      put(k, cx + dx, cy + dy, 1);
    });
  },
};

// The labels: each class of the cut with species in view, with its species'
// count (in view) and where to name it: on a grid of cells of equal
// area (72 of longitude by 36 of z), the cell that holds most of its species,
// at their mean there (a taxon's mean over the whole sphere can fall between
// its territories, or in another's). Named once the names have loaded.
const GRID_LON = 72, GRID_Z = 36;
function clusters() {
  const keyOf = new Int32Array(n), cellOf = new Int32Array(n), total = new Map(), inCell = new Map();
  for (let k = 0; k < n; k++) {
    const key = cutOf[umapRows[k]];
    if (!inView[k] || key < 0) { keyOf[k] = -1; continue; }
    const lon = Math.atan2(uy[k], ux[k]);
    const cell = Math.min(GRID_LON - 1, Math.floor((lon + Math.PI) / (2 * Math.PI) * GRID_LON))
      + GRID_LON * Math.min(GRID_Z - 1, Math.floor((uz[k] + 1) / 2 * GRID_Z));
    keyOf[k] = key; cellOf[k] = cell;
    total.set(key, (total.get(key) ?? 0) + 1);
    const kc = key * GRID_LON * GRID_Z + cell;
    inCell.set(kc, (inCell.get(kc) ?? 0) + 1);
  }
  const best = new Map();
  for (const [kc, c] of inCell) {
    const key = Math.floor(kc / (GRID_LON * GRID_Z));
    if (!best.has(key) || c > best.get(key).c) best.set(key, { c, cell: kc % (GRID_LON * GRID_Z) });
  }
  const at = new Map();
  for (let k = 0; k < n; k++) {
    const key = keyOf[k];
    if (key < 0 || cellOf[k] !== best.get(key).cell) continue;
    const a = at.get(key) ?? at.set(key, [0, 0, 0]).get(key);
    a[0] += ux[k]; a[1] += uy[k]; a[2] += uz[k];
  }
  const out = [];
  for (const [key, [x, y, z]] of at) {
    const len = Math.hypot(x, y, z) || 1;
    out.push({ key, x: x / len, y: y / len, z: z / len, count: total.get(key) });
  }
  return out.sort((a, b) => b.count - a.count);
}
const labelName = (key) => names?.[key]?.split("\t", 1)[0] ?? "";
// One point of the sphere as the projection draws it, [x, y] in the view's
// units, or null when it is hidden (the far side of the globe, outside the
// frame).
function projected({ lon, lat, r, cx, cy, frame: f }, px, py, pz, globe) {
  const cl = Math.cos(lon), sl = Math.sin(lon), cp = Math.cos(lat), sp = Math.sin(lat);
  const a = px * cl + py * sl, x = a * cp + pz * sp, y = -px * sl + py * cl, z = -a * sp + pz * cp;
  if (globe) {
    if (x <= 0.05) return null;
    const dx = r * y, dy = -r * z;
    return dx * dx + dy * dy > f * f ? null : [cx + dx, cy + dy];
  }
  const la = Math.asin(Math.max(-1, Math.min(1, z)));
  if (Math.abs(la) > MAX_LAT) return null;
  const dx = r * Math.atan2(y, x), dy = -r * Math.log(Math.tan(Math.PI / 4 + la / 2));
  return Math.abs(dx) > f || Math.abs(dy) > f ? null : [cx + dx, cy + dy];
}
// The labels drawn, the larger taxa first, each left out where it would
// overlap one already drawn.
const LABEL_FONT = '600 11px "IBM Plex Sans", system-ui, sans-serif';
function drawLabels(f) {
  if (!labels || !names) return;
  const globe = projection.value === "globe", placed = [], style = getComputedStyle(document.body);
  ctx.font = LABEL_FONT; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.lineJoin = "round"; ctx.lineWidth = 3;
  ctx.strokeStyle = style.getPropertyValue("--paper"); ctx.fillStyle = style.getPropertyValue("--ink");
  for (const l of labels) {
    const p = projected(f, l.x, l.y, l.z, globe);
    if (!p) continue;
    const text = labelName(l.key);
    if (!text) continue;
    const w = ctx.measureText(text).width + 4, h = 14;
    const box = [p[0] - w / 2, p[1] - h / 2, p[0] + w / 2, p[1] + h / 2];
    if (placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
    placed.push(box);
    ctx.strokeText(text, p[0], p[1]);
    ctx.fillText(text, p[0], p[1]);
  }
}

// The view: the sphere turned by (`lon`, `lat`), in a frame fitted to the
// window with a margin, which stays put: zooming (by `zoom`, about the frame's
// centre) enlarges what is inside it, and dragging inside it turns the sphere
// under the pointer, in both projections.
const canvas = document.querySelector("canvas"), ctx = canvas.getContext("2d");
const view = { lon: 0, lat: 0, zoom: 1 };
// the projection chosen among the radio buttons, as `projection.value`
const projectionField = document.getElementById("projection");
const projection = { get value() { return projectionField.querySelector("input:checked").value; } };
function frame() {
  const w = innerWidth, h = innerHeight, side = Math.min(w, h) - 80;
  const r = (projection.value === "globe" ? side / 2 : side / (2 * Math.PI)) * view.zoom;
  return { lon: view.lon, lat: view.lat, r, cx: w / 2, cy: h / 2, frame: side / 2 };
}
function draw() {
  const dpr = devicePixelRatio, w = innerWidth, h = innerHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }
  const W = canvas.width, H = canvas.height, pixels = ctx.createImageData(W, H), px = pixels.data;
  const f = frame(), d = { ...f, r: f.r * dpr, cx: f.cx * dpr, cy: f.cy * dpr, frame: f.frame * dpr };
  // one pixel per species, a square of more as the view zooms in, the
  // later over the earlier
  const size = Math.max(1, Math.min(6, Math.round(view.zoom / 3)));
  inView.fill(0);
  PROJECTIONS[projection.value]((k, x, y, shade) => {
    inView[k] = 1;
    const sx = Math.floor(x), sy = Math.floor(y);
    if (sx < 0 || sy < 0 || sx >= W || sy >= H) return;
    const c = umapRows[k] * 3;
    for (let yy = sy; yy < Math.min(H, sy + size); yy++) for (let xx = sx; xx < Math.min(W, sx + size); xx++) {
      const p = (yy * W + xx) * 4;
      px[p] = colors[c] * shade; px[p + 1] = colors[c + 1] * shade; px[p + 2] = colors[c + 2] * shade; px[p + 3] = 255;
    }
  }, d);
  ctx.putImageData(pixels, 0, 0);
  // the frame: the sphere's rim, or the map's edge, a hairline
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.strokeStyle = getComputedStyle(document.body).getPropertyValue("--ink-2");
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  if (projection.value === "globe") ctx.arc(f.cx, f.cy, f.frame, 0, 2 * Math.PI);
  else ctx.rect(f.cx - f.frame, f.cy - f.frame, 2 * f.frame, 2 * f.frame);
  ctx.stroke();
  drawLabels(f);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  recut();
}
// The cut, its colors and labels made again once the view has stood still a
// moment (from the species in view as last drawn), unless the view is as it
// was at the last cut.
let cutTimer = 0, cutView = "";
const viewKey = () => [view.lon, view.lat, view.zoom, projection.value, innerWidth, innerHeight].join();
function recut() {
  clearTimeout(cutTimer);
  const key = viewKey();
  if (key === cutView) return;
  cutTimer = setTimeout(() => {
    cutView = key;
    cutNow();
  }, 250);
}
function cutNow() {
  mdlCut();
  colors = speciesColors();
  labels = clusters();
  draw();
}
let pending = false;
const redraw = () => { if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; draw(); }); } };

// (whether a point of the window is inside the frame)
function inside(x, y) {
  const { cx, cy, frame: f } = frame(), dx = x - cx, dy = y - cy;
  return projection.value === "globe" ? dx * dx + dy * dy <= f * f : Math.abs(dx) <= f && Math.abs(dy) <= f;
}
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  view.zoom = Math.min(64, Math.max(1, view.zoom * Math.exp(-e.deltaY * 0.002)));
  redraw();
}, { passive: false });
// dragging turns the sphere as far as the pointer moves over it: a pixel
// across is 1 / r radians
let drag = null;
canvas.addEventListener("pointerdown", (e) => {
  if (!inside(e.clientX, e.clientY)) return;
  drag = { x: e.clientX, y: e.clientY };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", (e) => {
  canvas.style.cursor = drag ? "grabbing" : inside(e.clientX, e.clientY) ? "grab" : "default";
  if (!drag) return;
  const { r } = frame();
  view.lon -= (e.clientX - drag.x) / r;
  view.lat += (e.clientY - drag.y) / r;
  drag = { x: e.clientX, y: e.clientY };
  redraw();
});
canvas.addEventListener("pointerup", () => { drag = null; });
canvas.addEventListener("dblclick", () => { Object.assign(view, { lon: 0, lat: 0, zoom: 1 }); redraw(); });
addEventListener("resize", redraw);
projectionField.addEventListener("change", redraw);
document.getElementById("count").textContent = `${new Intl.NumberFormat("en").format(species.length)} species`;
// a first drawing (grey) to see what is in view, then the first cut at once
colors = speciesColors();
draw();
cutView = viewKey();
clearTimeout(cutTimer);
cutNow();
loadNames().then(redraw);
