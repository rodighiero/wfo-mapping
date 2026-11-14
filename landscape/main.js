// The landscape: the species alone, one point each, where
// data/landscape_umap.py put them with UMAP from the taxonomy alone, on a
// sphere, drawn as a globe or as a map in Mercator's projection (see
// PROJECTIONS).
// Colored by major group, as the dendrogram is, or by order, family or genus,
// to see whether those come out as territories. Zoom with the wheel, turn
// the sphere by dragging inside the frame, double-click to see it as it was.

import { data, loadData } from "../dendrogram/data.js";
import { ladderOrder } from "../dendrogram/tree.js";
import { GROUP_PALETTE, OTHER_GREY, shown } from "../dendrogram/colors.js";

await loadData();
const { inf, parent, level, group } = data;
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

// Each major group's color, handed out as the dendrogram does (main.js,
// assignGroupColors): from the largest group, in the order they come.
function groupColors() {
  const size = new Array(inf.groups.length).fill(0), order = [];
  for (const i of species) {
    const g = group[i];
    if (g === inf.no_group) continue;
    if (!size[g]) order.push(g);
    size[g]++;
  }
  const bySize = [...order].sort((a, b) => size[b] - size[a]);
  const colored = new Set(bySize.slice(0, GROUP_PALETTE.length));
  const start = order.indexOf(bySize[0]);
  const colors = new Array(inf.groups.length).fill(OTHER_GREY);
  let slot = 0;
  for (let k = 0; k < order.length; k++) {
    const g = order[(start + k) % order.length];
    if (colored.has(g)) colors[g] = GROUP_PALETTE[slot++];
  }
  return colors;
}
// (a species' ancestor at `rank`, or the nearest coarser one when it has none)
function ancestorAt(i, rank) {
  while (i > 0 && level[i] > rank) i = parent[i];
  return i;
}
const rgbOf = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));

// Each species' color, as [r, g, b] at 3 × its row, by `coloring`: "group",
// or a rank whose taxa take hues in turn (the golden angle apart, so
// neighbours differ), handed out in the dendrogram's order.
function speciesColors(coloring) {
  const out = new Uint8Array(inf.count * 3);
  if (coloring === "group") {
    const colors = groupColors().map((c) => rgbOf(shown(c)));
    const grey = rgbOf(shown(OTHER_GREY));
    for (const i of species) out.set(colors[group[i]] ?? grey, i * 3);
    return out;
  }
  const rank = inf.ranks.indexOf(coloring), hue = new Map();
  const dark = document.documentElement.dataset.theme === "dark";
  for (const i of species) {
    const a = ancestorAt(i, rank);
    if (!hue.has(a)) hue.set(a, (hue.size * 137.508) % 360);
    out.set(hslRgb(hue.get(a), 0.55, dark ? 0.6 : 0.5), i * 3);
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

let colors;
// Each species' place on the sphere, as a unit vector (x towards longitude 0
// on the equator, y towards 90° east, z towards the north pole).
const n = umapRows.length, ux = new Float32Array(n), uy = new Float32Array(n), uz = new Float32Array(n);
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

// The view: the sphere turned by (`lon`, `lat`), in a frame fitted to the
// window with a margin, which stays put: zooming (by `zoom`, about the frame's
// centre) enlarges what is inside it, and dragging inside it turns the sphere
// under the pointer, in both projections.
const canvas = document.querySelector("canvas"), ctx = canvas.getContext("2d");
const view = { lon: 0, lat: 0, zoom: 1 };
const projection = document.getElementById("projection");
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
  PROJECTIONS[projection.value]((k, x, y, shade) => {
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
  ctx.setTransform(1, 0, 0, 1, 0, 0);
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
projection.addEventListener("change", redraw);

const select = document.getElementById("coloring");
select.addEventListener("change", () => { colors = speciesColors(select.value); redraw(); });
document.getElementById("count").textContent = `${new Intl.NumberFormat("en").format(species.length)} species`;
colors = speciesColors(select.value);
draw();
