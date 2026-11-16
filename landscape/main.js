// The landscape: the species alone, one point each, where
// data/landscape_umap.py put them with UMAP from the taxonomy alone, on a
// sphere, drawn as a globe or as a map in Mercator's projection (see
// PROJECTIONS, where others can join). Zoom with the wheel, turn the sphere by dragging inside the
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

// Each species' color, as [r, g, b, 255] at 4 × its place in umapRows: its
// class's hue, by the class's place in the dendrogram's order (the golden
// angle apart, so neighbours differ), grey until the first cut; each class's
// worked out once.
function speciesColors() {
  const out = new Uint8Array(umapRows.length * 4), grey = rgbOf(shown(OTHER_GREY)), hue = new Map();
  const dark = document.documentElement.dataset.theme === "dark";
  for (let k = 0; k < umapRows.length; k++) {
    const c = cutOf[umapRows[k]];
    let rgb = hue.get(c);
    if (!rgb) hue.set(c, rgb = c < 0 ? grey : hslRgb((ladderPlace[c] * 137.508) % 360, 0.55, dark ? 0.6 : 0.5));
    out[4 * k] = rgb[0]; out[4 * k + 1] = rgb[1]; out[4 * k + 2] = rgb[2]; out[4 * k + 3] = 255;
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
// The projections, each defined once, for the species, their labels, the
// frame and the pointer alike (a new one needs only an entry here):
// `point(x, y, z, out)` takes a point of the sphere already turned (see
// turn: x towards the viewer, y to the right, z up) to out = [x, y, shade]
// on a projection of radius 1, y downwards, or returns false where the
// projection does not show it; `scale(side)` the radius that fits it in a
// frame `side` across; `within(dx, dy, f)` whether a point that far from the
// centre is inside the frame, `f` its half side; `outline(ctx, cx, cy, f)` the
// frame's path. Globe: orthographic, the near side only, darker towards the
// rim, in a round frame. Mercator: cut at the latitude that makes it square
// (±85.05°, as web maps are), 2π a side, in a square frame.
const MAX_LAT = 2 * Math.atan(Math.exp(Math.PI)) - Math.PI / 2;
const round = {
  within: (dx, dy, f) => dx * dx + dy * dy <= f * f,
  outline: (ctx, cx, cy, f) => ctx.arc(cx, cy, f, 0, 2 * Math.PI),
};
const square = {
  within: (dx, dy, f) => Math.abs(dx) <= f && Math.abs(dy) <= f,
  outline: (ctx, cx, cy, f) => ctx.rect(cx - f, cy - f, 2 * f, 2 * f),
};
const PROJECTIONS = {
  globe: {
    ...round,
    scale: (side) => side / 2,
    point(x, y, z, out) {
      if (x <= 0) return false;
      out[0] = y; out[1] = -z; out[2] = 0.35 + 0.65 * x;
      return true;
    },
  },
  mercator: {
    ...square,
    scale: (side) => side / (2 * Math.PI),
    point(x, y, z, out) {
      const lat = Math.asin(Math.max(-1, Math.min(1, z)));
      if (Math.abs(lat) > MAX_LAT) return false;
      out[0] = Math.atan2(y, x); out[1] = -Math.log(Math.tan(Math.PI / 4 + lat / 2)); out[2] = 1;
      return true;
    },
  },
};
// The sphere turned by `lon` about its axis and then tilted by `lat`
// (radians), so that the point then at longitude and latitude 0 faces the
// viewer: the point (px, py, pz) turned into `out`, in the axes of point
// above.
function turn({ lon, lat }, px, py, pz, out) {
  const cl = Math.cos(lon), sl = Math.sin(lon), cp = Math.cos(lat), sp = Math.sin(lat);
  const a = px * cl + py * sl;
  out[0] = a * cp + pz * sp; out[1] = -px * sl + py * cl; out[2] = -a * sp + pz * cp;
}
// The species as the chosen projection draws them, `put(k, x, y, shade)` in
// the view's units, drawn at radius `r` about (`cx`, `cy`) and only within the
// frame, `frame` from the centre (the frame stays put as the view zooms).
function projectAll(view, put) {
  const p = PROJECTIONS[projection.value], out = [0, 0, 0], { r, cx, cy, frame: f } = view;
  const cl = Math.cos(view.lon), sl = Math.sin(view.lon), cp = Math.cos(view.lat), sp = Math.sin(view.lat);
  for (let k = 0; k < n; k++) {
    const a = ux[k] * cl + uy[k] * sl;
    if (!p.point(a * cp + uz[k] * sp, -ux[k] * sl + uy[k] * cl, -a * sp + uz[k] * cp, out)) continue;
    const dx = r * out[0], dy = r * out[1];
    if (p.within(dx, dy, f)) put(k, cx + dx, cy + dy, out[2]);
  }
}
// One point of the sphere as the chosen projection draws it, [x, y] in the
// view's units, or null when it is hidden.
function projectOne(view, px, py, pz) {
  const p = PROJECTIONS[projection.value], t = [0, 0, 0], out = [0, 0, 0], { r, cx, cy, frame: f } = view;
  turn(view, px, py, pz, t);
  if (!p.point(t[0], t[1], t[2], out)) return null;
  const dx = r * out[0], dy = r * out[1];
  return p.within(dx, dy, f) ? [cx + dx, cy + dy] : null;
}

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
// The labels drawn, the larger taxa first, each left out where it would
// overlap one already drawn.
const LABEL_FONT = '600 11px "IBM Plex Sans", system-ui, sans-serif';
const labelWidth = new Map();   // each name's width in LABEL_FONT, measured once
function drawLabels(f) {
  if (!labels || !names) return;
  const placed = [], style = getComputedStyle(document.body);
  ctx.font = LABEL_FONT; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.lineJoin = "round"; ctx.lineWidth = 3;
  ctx.strokeStyle = style.getPropertyValue("--paper"); ctx.fillStyle = style.getPropertyValue("--ink");
  for (const l of labels) {
    const p = projectOne(f, l.x, l.y, l.z);
    if (!p) continue;
    const text = labelName(l.key);
    if (!text) continue;
    const w = (labelWidth.get(text) ?? labelWidth.set(text, ctx.measureText(text).width + 4).get(text)), h = 14;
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
// Two canvases, one over the other: the species, drawn by WebGL as points
// (the projection worked out here, each species' place uploaded each frame,
// its color only when the cut changes), and over them, in 2D, the frame and
// the labels, which also takes the pointer.
const glCanvas = document.getElementById("points"), canvas = document.getElementById("labels");
const ctx = canvas.getContext("2d"), gl = glCanvas.getContext("webgl2", { antialias: false });
if (!gl) {
  const message = "this page needs WebGL 2";
  document.body.prepend(Object.assign(document.createElement("p"), { textContent: message }));
  throw new Error(message);
}
const points = (() => {
  const shader = (type, source) => {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    return sh;
  };
  // place: x, y in device pixels from the top left, and the shade (0 hides)
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, `#version 300 es
    in vec3 place; in vec4 color;
    uniform vec2 pixel; uniform float size;
    out vec4 tint;
    void main() {
      gl_Position = place.z > 0.0 ? vec4(place.x * pixel.x - 1.0, 1.0 - place.y * pixel.y, 0.0, 1.0) : vec4(2.0, 2.0, 0.0, 1.0);
      gl_PointSize = size;
      tint = vec4(color.rgb * place.z, 1.0);
    }`));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, `#version 300 es
    precision mediump float;
    in vec4 tint; out vec4 outColor;
    void main() { outColor = tint; }`));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const placeBuf = gl.createBuffer(), colorBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, placeBuf);
  gl.bufferData(gl.ARRAY_BUFFER, n * 3 * 4, gl.DYNAMIC_DRAW);
  const placeAt = gl.getAttribLocation(program, "place");
  gl.enableVertexAttribArray(placeAt);
  gl.vertexAttribPointer(placeAt, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, colorBuf);
  const colorAt = gl.getAttribLocation(program, "color");
  gl.enableVertexAttribArray(colorAt);
  gl.vertexAttribPointer(colorAt, 4, gl.UNSIGNED_BYTE, true, 0, 0);
  const pixel = gl.getUniformLocation(program, "pixel"), size = gl.getUniformLocation(program, "size");
  let shownColors = null;
  return {
    place: new Float32Array(n * 3),
    draw(W, H, pointSize) {
      if (shownColors !== colors) {
        gl.bindBuffer(gl.ARRAY_BUFFER, colorBuf);
        gl.bufferData(gl.ARRAY_BUFFER, colors, gl.STATIC_DRAW);
        shownColors = colors;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, placeBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.place);
      gl.viewport(0, 0, W, H);
      gl.uniform2f(pixel, 2 / W, 2 / H);
      gl.uniform1f(size, pointSize);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.POINTS, 0, n);
    },
  };
})();
const view = { lon: 0, lat: 0, zoom: 1 };
// the projection chosen among the radio buttons, as `projection.value`
const projectionField = document.getElementById("projection");
const projection = { get value() { return projectionField.querySelector("input:checked").value; } };
function frame() {
  const w = innerWidth, h = innerHeight, side = Math.min(w, h) - 80;
  const r = PROJECTIONS[projection.value].scale(side) * view.zoom;
  return { lon: view.lon, lat: view.lat, r, cx: w / 2, cy: h / 2, frame: side / 2 };
}
function draw() {
  const dpr = devicePixelRatio, w = innerWidth, h = innerHeight;
  for (const c of [glCanvas, canvas]) {
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    }
  }
  const W = canvas.width, H = canvas.height, place = points.place;
  const f = frame(), d = { ...f, r: f.r * dpr, cx: f.cx * dpr, cy: f.cy * dpr, frame: f.frame * dpr };
  // one pixel per species, a square of more as the view zooms in, the
  // later over the earlier
  const size = Math.max(1, Math.min(6, Math.round(view.zoom / 3)));
  inView.fill(0);
  place.fill(0);
  projectAll(d, (k, x, y, shade) => {
    inView[k] = 1;
    place[3 * k] = x + size / 2; place[3 * k + 1] = y + size / 2; place[3 * k + 2] = shade;
  });
  points.draw(W, H, size);
  // the frame: the sphere's rim, or the map's edge, a hairline
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.strokeStyle = getComputedStyle(document.body).getPropertyValue("--ink-2");
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  PROJECTIONS[projection.value].outline(ctx, f.cx, f.cy, f.frame);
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
  return PROJECTIONS[projection.value].within(dx, dy, f);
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
