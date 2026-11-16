// The landscape: the species alone, one white point each, where
// data/landscape_umap.py put them with UMAP from the taxonomy alone, on a
// sphere, drawn as a globe or as a map in Mercator's projection (see
// PROJECTIONS, where others can join), with elevation lines where the
// species are dense (see dem and drawContours). Zoom with the wheel, turn the
// sphere by dragging inside the frame, double-click to see it as it was.
// Named by the taxa of Li & Abe's MDL tree cut of the species in view, as
// they lie on the screen (see mdlCut), recut as the view settles: each taxon
// named where most of its species are on the screen (see clusters), the
// larger first and larger, as many as fit inside the frame without
// overlapping (see drawLabels); alike in every projection.

import { data, names, loadData, loadNames } from "../data.js";

await loadData();
const { inf, parent, level } = data;
const SPECIES = inf.ranks.indexOf("species");
// the species' rows, in row order, and UMAP's places, longitude and latitude
// in radians per species in that order
const species = [];
for (let i = 0; i < inf.count; i++) if (level[i] === SPECIES) species.push(i);
const umapRows = Uint32Array.from(species);
const umapXY = await fetch(new URL("../../data/web_landscape.bin", import.meta.url))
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
// The species' places on the screen are described too, so that the cut
// follows what is seen, in any projection, and not only what is in view
// (which, the whole sphere in view, is the whole tree, cut at its root):
// each class in view a round Gaussian about its species' mean, three
// parameters more (the mean, the spread), and f·log2(v / δ²) bits for its
// species' places, v its variance along an axis, δ the labels' grain (about
// a label's size: no class is worth splitting into parts closer than that;
// see labelType). Exact in
// one bottom-up pass: each taxon keeps the cheaper of itself as one class or
// its children's best cuts. Rows are in tree order, parents first; species
// are the leaves. cutOf[i]: the class of row i (a row), for every species,
// in view or not.
const cutOf = new Int32Array(inf.count).fill(-1);
const leaves = new Float64Array(inf.count);
for (const i of species) leaves[i] = 1;
for (let i = inf.count - 1; i > 0; i--) if (level[i] <= SPECIES) leaves[parent[i]] += leaves[i];
function mdlCut() {
  const N = inf.count, f = new Float64Array(N), kids = new Float64Array(N), keep = new Uint8Array(N);
  // per taxon, its species' places in view summed: x, y, x² + y²
  const X = new Float64Array(N), Y = new Float64Array(N), Q = new Float64Array(N);
  let S = 0;
  for (let k = 0; k < n; k++) {
    if (!inView[k]) continue;
    const i = umapRows[k];
    f[i] = 1; X[i] = sx[k]; Y[i] = sy[k]; Q[i] = sx[k] * sx[k] + sy[k] * sy[k]; S++;
  }
  for (let i = N - 1; i > 0; i--) {
    if (level[i] > SPECIES) continue;
    const p = parent[i];
    f[p] += f[i]; X[p] += X[i]; Y[p] += Y[i]; Q[p] += Q[i];
  }
  const param = 0.5 * Math.log2(Math.max(2, S)), d2 = labelType.grain ** 2, best = new Float64Array(N);
  for (let i = N - 1; i >= 0; i--) {
    if (level[i] > SPECIES || !leaves[i]) continue;
    let self = param;
    if (f[i]) {
      const mx = X[i] / f[i], my = Y[i] / f[i], v = Math.max(d2, (Q[i] / f[i] - mx * mx - my * my) / 2);
      self += 3 * param - f[i] * Math.log2(f[i] / (S * leaves[i])) + f[i] * Math.log2(v / d2);
    }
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
}
// Each species' color, as [r, g, b, 255] at 4 × its place in umapRows: all
// pure white (black by day, on white paper).
function speciesColors() {
  const v = document.documentElement.dataset.theme === "dark" ? 255 : 0;
  const out = new Uint8Array(umapRows.length * 4).fill(v);
  for (let k = 0; k < umapRows.length; k++) out[4 * k + 3] = 255;
  return out;
}

let colors, labels;
// Each species' place on the sphere, as a unit vector (x towards longitude 0
// on the equator, y towards 90° east, z towards the north pole).
const n = umapRows.length, ux = new Float32Array(n), uy = new Float32Array(n), uz = new Float32Array(n);
// which species the last drawing put in view (by place in umapRows), and
// where on the screen (CSS pixels), for the MDL cut and the labels
const inView = new Uint8Array(n), sx = new Float32Array(n), sy = new Float32Array(n);
for (let k = 0; k < n; k++) {
  const lon = umapXY[2 * k], lat = umapXY[2 * k + 1];
  ux[k] = Math.cos(lat) * Math.cos(lon); uy[k] = Math.cos(lat) * Math.sin(lon); uz[k] = Math.sin(lat);
}

// The elevation: the species' density on the sphere, as Sewall Wright's
// landscapes rise where the forms are many: each species a Gaussian bump of
// DEM_SIGMA (an angle) about it, summed on a grid of DEM_CELL (longitude by
// latitude). Separable: first along each parallel, the bump as wide in
// longitude as the parallel is short (round the antimeridian; near the poles
// the whole parallel), then along the meridians (none past the poles). No
// share of a cell's area enters, so the small cells near the poles make no
// false peaks. Its lines (LEVELS) rise geometrically from LOWEST × the
// median elevation, by area, to the highest, every INDEX-th an index line.
const DEM_CELL = Math.PI / 360, DEM_SIGMA = 2 * Math.PI / 180, LEVELS = 16, INDEX = 5;
// the lowest line, as a share of the median elevation (lower, wider hills
// that run into each other)
const LOWEST = 0.5;
const DEM_LON = 720, DEM_LAT = 360;
const cosLat = (j) => Math.cos((j + 0.5) * DEM_CELL - Math.PI / 2);
const dem = (() => {
  const count = new Float64Array(DEM_LON * DEM_LAT);
  for (let k = 0; k < n; k++) {
    const i = Math.min(DEM_LON - 1, Math.floor((Math.atan2(uy[k], ux[k]) + Math.PI) / DEM_CELL));
    const j = Math.min(DEM_LAT - 1, Math.floor((Math.asin(Math.max(-1, Math.min(1, uz[k]))) + Math.PI / 2) / DEM_CELL));
    count[j * DEM_LON + i]++;
  }
  // (a Gaussian of `sigma` cells, its peak 1, at most `max` cells either side)
  const bump = (sigma, max) => {
    const r = Math.min(max, Math.ceil(3 * sigma));
    return Float64Array.from({ length: 2 * r + 1 }, (_, t) => Math.exp(-0.5 * ((t - r) / sigma) ** 2));
  };
  const along = new Float64Array(DEM_LON * DEM_LAT);
  for (let j = 0; j < DEM_LAT; j++) {
    const w = bump(DEM_SIGMA / DEM_CELL / Math.max(1e-3, cosLat(j)), (DEM_LON - 1) / 2 | 0), r = (w.length - 1) / 2;
    const row = j * DEM_LON;
    for (let i = 0; i < DEM_LON; i++) {
      const c = count[row + i];
      if (!c) continue;
      for (let t = -r; t <= r; t++) along[row + ((i + t) % DEM_LON + DEM_LON) % DEM_LON] += c * w[t + r];
    }
  }
  const out = new Float32Array(DEM_LON * DEM_LAT), w = bump(DEM_SIGMA / DEM_CELL, DEM_LAT), r = (w.length - 1) / 2;
  for (let j = 0; j < DEM_LAT; j++) for (let t = -r; t <= r; t++) {
    const jj = j + t;
    if (jj < 0 || jj >= DEM_LAT) continue;
    const wt = w[t + r];
    for (let i = 0; i < DEM_LON; i++) out[j * DEM_LON + i] += wt * along[jj * DEM_LON + i];
  }
  return out;
})();
const levels = (() => {
  const order = Array.from(dem.keys()).sort((a, b) => dem[a] - dem[b]);
  const area = (c) => cosLat(Math.floor(c / DEM_LON));
  let total = 0, half = 0, median = 0;
  for (const c of order) total += area(c);
  for (const c of order) if ((half += area(c)) >= total / 2) { median = dem[c]; break; }
  const top = dem[order[order.length - 1]], low = Math.max(LOWEST * median, top * 1e-3);
  return Array.from({ length: LEVELS }, (_, t) => low * (top / low) ** (t / LEVELS));
})();
// (the elevation at a point of the sphere, bilinear between the cells' centres)
function elevation(px, py, pz) {
  const x = (Math.atan2(py, px) + Math.PI) / DEM_CELL - 0.5;
  const y = Math.max(0, Math.min(DEM_LAT - 1.001, (Math.asin(Math.max(-1, Math.min(1, pz))) + Math.PI / 2) / DEM_CELL - 0.5));
  const i0 = Math.floor(x), j0 = Math.floor(y), fx = x - i0, fy = y - j0;
  const a = (i0 % DEM_LON + DEM_LON) % DEM_LON, b = (a + 1) % DEM_LON, r0 = j0 * DEM_LON, r1 = r0 + DEM_LON;
  return (dem[r0 + a] * (1 - fx) + dem[r0 + b] * fx) * (1 - fy) + (dem[r1 + a] * (1 - fx) + dem[r1 + b] * fx) * fy;
}
// The projections, each defined once, for the species, their labels, the
// frame and the pointer alike (a new one needs only an entry here):
// `point(x, y, z, out)` takes a point of the sphere already turned (see
// turn: x towards the viewer, y to the right, z up) to out = [x, y, shade]
// on a projection of radius 1, y downwards, or returns false where the
// projection does not show it; `invert(X, Y, out)` the other way, a point of
// the projection back to out = [x, y, z] on the sphere, or false off it; `scale(side)` the radius that fits it in a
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
    invert(X, Y, out) {
      const d = X * X + Y * Y;
      if (d > 1) return false;
      out[0] = Math.sqrt(1 - d); out[1] = X; out[2] = -Y;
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
    invert(X, Y, out) {
      const lat = 2 * Math.atan(Math.exp(-Y)) - Math.PI / 2;
      if (Math.abs(X) > Math.PI || Math.abs(lat) > MAX_LAT) return false;
      out[0] = Math.cos(lat) * Math.cos(X); out[1] = Math.cos(lat) * Math.sin(X); out[2] = Math.sin(lat);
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
// (turn undone: a point in the viewer's axes back to the sphere's)
function unturn({ lon, lat }, x, y, z, out) {
  const cl = Math.cos(lon), sl = Math.sin(lon), cp = Math.cos(lat), sp = Math.sin(lat);
  const a = x * cp - z * sp;
  out[0] = a * cl - y * sl; out[1] = a * sl + y * cl; out[2] = x * sp + z * cp;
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
// count (in view) and where to name it: on a grid of square cells of the
// screen (CELL a side), the cell that holds most of its species, at their
// mean there (a taxon's mean can fall between its territories, or in
// another's), kept as a point of the sphere (their mean direction), so that
// the label goes with them as the sphere turns. Named once the names have
// loaded.
const CELL = 48;   // CSS pixels
function clusters() {
  const cols = Math.ceil(innerWidth / CELL) + 1, cells = cols * (Math.ceil(innerHeight / CELL) + 1);
  const keyOf = new Int32Array(n), cellOf = new Int32Array(n), total = new Map(), inCell = new Map();
  for (let k = 0; k < n; k++) {
    const key = cutOf[umapRows[k]];
    if (!inView[k] || key < 0) { keyOf[k] = -1; continue; }
    const cell = Math.max(0, Math.floor(sx[k] / CELL)) + cols * Math.max(0, Math.floor(sy[k] / CELL));
    keyOf[k] = key; cellOf[k] = cell;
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
// The labels' type, as set in its panel (see index.html), applied as it is
// changed: the font's family, its weight, the smallest and the largest size
// (CSS pixels), the halo's width, the spacing kept between labels, the grain
// of the cut (see mdlCut), and whether genera and the ranks below are in
// italic, as botanists write them.
const FONTS = {
  sans: '"IBM Plex Sans", system-ui, sans-serif',
  serif: '"IBM Plex Serif", Georgia, serif',
  mono: '"IBM Plex Mono", ui-monospace, monospace',
};
const GENUS = inf.ranks.indexOf("genus");
const typeField = document.getElementById("type"), typeInputs = [...typeField.querySelectorAll("[name]")];
const labelType = {};
function readType() {
  for (const el of typeInputs) {
    labelType[el.name] = el.type === "checkbox" ? el.checked : el.tagName === "SELECT" ? el.value : Number(el.value);
    if (el.nextElementSibling?.tagName === "OUTPUT") el.nextElementSibling.value = el.value;
  }
}
const labelFont = (size, italic) =>
  `${italic ? "italic " : ""}${labelType.weight} ${size}px ${FONTS[labelType.font] ?? FONTS.sans}`;
const labelWidth = new Map();   // each name's width in each font, measured once
// (the type's font fetched, if it is not yet, and the labels measured again)
function loadType() {
  const sample = [false, true].map((italic) => labelFont(16, italic));
  Promise.all(sample.map((font) => document.fonts.load(font))).catch(() => {})
    .then(() => { labelWidth.clear(); redraw(); });
}
// The labels drawn, the larger taxa first and in larger type (by the log of
// their species in view, the largest's the largest), each moved towards the
// centre as little as keeps it inside the frame, and left out where it would
// come within the spacing of one already drawn, or of the panel or the menu.
const panel = document.querySelector("header"), menu = document.querySelector("nav.views");
function drawLabels(f) {
  if (!labels || !names) return;
  const p = PROJECTIONS[projection.value], style = getComputedStyle(document.body), g = labelType.gap;
  const placed = [panel, menu].filter(Boolean).map((el) => {
    const b = el.getBoundingClientRect();
    return [b.left - g, b.top - g, b.right + g, b.bottom + g];
  });
  // (whether a label w × h centred at (x, y) lies inside the frame)
  const fits = (x, y, w, h) => [-1, 1].every((sxn) => [-1, 1].every((syn) =>
    p.within(x + sxn * w / 2 - f.cx, y + syn * h / 2 - f.cy, f.frame)));
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
  ctx.strokeStyle = style.getPropertyValue("--paper"); ctx.fillStyle = style.getPropertyValue("--ink");
  const most = Math.log(Math.max(2, labels[0]?.count ?? 2));
  const small = Math.min(labelType.small, labelType.large), large = Math.max(labelType.small, labelType.large);
  for (const l of labels) {
    const at = projectOne(f, l.x, l.y, l.z);
    if (!at) continue;
    const text = labelName(l.key);
    if (!text) continue;
    const size = Math.round(small + (large - small) * Math.log(l.count) / most);
    const font = labelFont(size, labelType.italic && level[l.key] >= GENUS);
    ctx.font = font;
    const id = font + text, w = labelWidth.get(id) ?? labelWidth.set(id, ctx.measureText(text).width + 4).get(id);
    const h = size * 1.3;
    let [x, y] = at;
    if (!fits(x, y, w, h)) {
      // the farthest out along the line from the centre that fits
      if (!fits(f.cx, f.cy, w, h)) continue;
      let lo = 0, hi = 1;
      for (let i = 0; i < 20; i++) {
        const mid = (lo + hi) / 2;
        if (fits(f.cx + (x - f.cx) * mid, f.cy + (y - f.cy) * mid, w, h)) lo = mid; else hi = mid;
      }
      x = f.cx + (x - f.cx) * lo; y = f.cy + (y - f.cy) * lo;
    }
    const box = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
    if (placed.some((b) => box[0] < b[2] + g && box[2] + g > b[0] && box[1] < b[3] + g && box[3] + g > b[1])) continue;
    placed.push(box);
    ctx.lineWidth = labelType.halo;
    if (labelType.halo > 0) ctx.strokeText(text, x, y);
    ctx.fillText(text, x, y);
  }
}

// The view: the sphere turned by (`lon`, `lat`), in a frame fitted to the
// window with a margin, which stays put: zooming (by `zoom`, about the frame's
// centre) enlarges what is inside it, and dragging inside it turns the sphere
// under the pointer, in both projections.
// Two canvases, one over the other: the species, drawn by WebGL as points
// (the projection worked out here, each species' place uploaded each frame,
// its color once), and over them, in 2D, the frame and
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
      if (showDots.checked) gl.drawArrays(gl.POINTS, 0, n);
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
// The elevation lines in view: the elevation sampled on a grid over the
// frame, every few pixels (at most CONTOUR_GRID a side), each node taken back
// to the sphere through the projection's invert (none off the map), then
// marching squares at each level, the lines interpolated along the cells'
// sides, a saddle settled by the cell's mean; one path per level, clipped to
// the frame, fainter the lower, every INDEX-th a little heavier.
const CONTOUR_GRID = 160;
function drawContours(f) {
  const p = PROJECTIONS[projection.value], step = Math.max(3, (2 * f.frame) / CONTOUR_GRID);
  const nx = Math.ceil((2 * f.frame) / step) + 1, x0 = f.cx - f.frame, y0 = f.cy - f.frame;
  const v = new Float32Array(nx * nx), s = [0, 0, 0], t = [0, 0, 0];
  for (let j = 0; j < nx; j++) for (let i = 0; i < nx; i++) {
    const X = (x0 + i * step - f.cx) / f.r, Y = (y0 + j * step - f.cy) / f.r;
    if (!p.invert(X, Y, s)) { v[j * nx + i] = NaN; continue; }
    unturn(f, s[0], s[1], s[2], t);
    v[j * nx + i] = elevation(t[0], t[1], t[2]);
  }
  const paths = levels.map(() => new Path2D());
  for (let l = 0; l < levels.length; l++) {
    const lev = levels[l], path = paths[l];
    for (let j = 0; j < nx - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const tl = v[j * nx + i], tr = v[j * nx + i + 1], bl = v[(j + 1) * nx + i], br = v[(j + 1) * nx + i + 1];
      const c = (tl >= lev ? 8 : 0) | (tr >= lev ? 4 : 0) | (br >= lev ? 2 : 0) | (bl >= lev ? 1 : 0);
      if (c === 0 || c === 15 || Number.isNaN(tl + tr + bl + br)) continue;
      const x = x0 + i * step, y = y0 + j * step;
      // the crossings on each side: top, right, bottom, left
      const top = () => [x + step * (lev - tl) / (tr - tl), y];
      const right = () => [x + step, y + step * (lev - tr) / (br - tr)];
      const bottom = () => [x + step * (lev - bl) / (br - bl), y + step];
      const left = () => [x, y + step * (lev - tl) / (bl - tl)];
      const seg = (a, b) => { const [ax, ay] = a(), [bx, by] = b(); path.moveTo(ax, ay); path.lineTo(bx, by); };
      const high = (tl + tr + bl + br) / 4 >= lev;
      switch (c) {
        case 1: case 14: seg(left, bottom); break;
        case 2: case 13: seg(bottom, right); break;
        case 3: case 12: seg(left, right); break;
        case 4: case 11: seg(top, right); break;
        case 6: case 9: seg(top, bottom); break;
        case 7: case 8: seg(left, top); break;
        case 5: if (high) { seg(left, top); seg(bottom, right); } else { seg(left, bottom); seg(top, right); } break;
        case 10: if (high) { seg(top, right); seg(left, bottom); } else { seg(left, top); seg(bottom, right); } break;
      }
    }
  }
  ctx.save();
  ctx.beginPath();
  p.outline(ctx, f.cx, f.cy, f.frame);
  ctx.clip();
  ctx.strokeStyle = getComputedStyle(document.body).getPropertyValue("--ink");
  // fainter low, stronger high: the valleys whisper, the summits speak
  paths.forEach((path, l) => {
    const index = (l + 1) % INDEX === 0, height = l / (levels.length - 1);
    ctx.globalAlpha = Math.min(1, 0.15 + 0.6 * height + (index ? 0.15 : 0));
    ctx.lineWidth = index ? 1.1 : 0.6;
    ctx.stroke(path);
  });
  ctx.restore();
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
    inView[k] = 1; sx[k] = x / dpr; sy[k] = y / dpr;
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
  if (showElevation.checked) drawContours(f);
  if (showLabels.checked) drawLabels(f);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  recut();
}
// The cut and its labels made again once the view has stood still a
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
// Dragging keeps the point grabbed under the pointer, in any projection: the
// point of the sphere under the pointer when it went down (`grip`), and at
// each move the view (lon, lat) that brings it under the pointer again (see
// viewBringing). Past the map's edge the pointer is taken back along its line
// from the centre to the last point on the map.
function underPointer(x, y) {
  const p = PROJECTIONS[projection.value], { r, cx, cy } = frame(), out = [0, 0, 0];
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
let drag = null, glide = 0;
const stopGlide = () => { cancelAnimationFrame(glide); glide = 0; };
canvas.addEventListener("pointerdown", (e) => {
  stopGlide();
  if (!inside(e.clientX, e.clientY)) return;
  const t = underPointer(e.clientX, e.clientY);
  if (!t) return;
  const grip = [0, 0, 0];
  unturn(view, t[0], t[1], t[2], grip);
  drag = { grip, trail: [{ t: e.timeStamp, lon: view.lon, lat: view.lat }] };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", (e) => {
  canvas.style.cursor = drag ? "grabbing" : inside(e.clientX, e.clientY) ? "grab" : "default";
  if (!drag) return;
  const t = underPointer(e.clientX, e.clientY);
  if (!t) return;
  const next = viewBringing(drag.grip, t);
  view.lon = next.lon; view.lat = next.lat;
  drag.trail.push({ t: e.timeStamp, lon: view.lon, lat: view.lat });
  while (drag.trail.length > 2 && e.timeStamp - drag.trail[0].t > SWIPE_WINDOW) drag.trail.shift();
  redraw();
});
canvas.addEventListener("pointerup", (e) => {
  if (!drag) return;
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
    draw();
    glide = Math.hypot(vLon, vLat) > GLIDE_MIN ? requestAnimationFrame(step) : 0;
  };
  glide = requestAnimationFrame(step);
});
canvas.addEventListener("pointercancel", () => { drag = null; });
canvas.addEventListener("dblclick", () => { stopGlide(); Object.assign(view, { lon: 0, lat: 0, zoom: 1 }); redraw(); });
addEventListener("resize", redraw);
projectionField.addEventListener("change", redraw);
// the species, the labels and the elevation lines, each shown or hidden by
// its checkbox (the
// species in view still cut, and labeled, when hidden)
const showDots = document.getElementById("show-dots"), showLabels = document.getElementById("show-labels");
const showElevation = document.getElementById("show-elevation");
document.getElementById("show").addEventListener("change", redraw);
// The projection, the checkboxes, the labels' type and whether its panel is
// open, kept in this browser (localStorage, "landscape:settings") and set
// again on the next visit; left as they are where the browser keeps nothing.
const SETTINGS = "landscape:settings", boxes = { dots: showDots, labels: showLabels, elevation: showElevation };
const typePanel = document.getElementById("type-panel");
try {
  const kept = JSON.parse(localStorage.getItem(SETTINGS) ?? "{}");
  const radio = projectionField.querySelector(`input[value="${kept.projection}"]`);
  if (radio) radio.checked = true;
  for (const [key, box] of Object.entries(boxes)) if (typeof kept[key] === "boolean") box.checked = kept[key];
  for (const el of typeInputs) {
    const v = kept.type?.[el.name];
    if (v === undefined) continue;
    if (el.type === "checkbox") el.checked = Boolean(v);
    else if (el.tagName !== "SELECT" || [...el.options].some((o) => o.value === v)) el.value = v;
  }
  if (typeof kept.typeOpen === "boolean") typePanel.open = kept.typeOpen;
} catch { /* nothing kept, or no storage */ }
const keepSettings = () => {
  try {
    const kept = { projection: projection.value, type: { ...labelType }, typeOpen: typePanel.open };
    for (const [key, box] of Object.entries(boxes)) kept[key] = box.checked;
    localStorage.setItem(SETTINGS, JSON.stringify(kept));
  } catch { /* no storage */ }
};
projectionField.addEventListener("change", keepSettings);
document.getElementById("show").addEventListener("change", keepSettings);
typePanel.addEventListener("toggle", keepSettings);
readType();
loadType();
// a change of type drawn at once; of the font, once it is fetched; of the
// grain, the cut made again (once a frame at most)
let regrain = 0;
typeField.addEventListener("input", (e) => {
  readType();
  keepSettings();
  if (e.target.name === "font" || e.target.name === "weight" || e.target.name === "italic") loadType();
  if (e.target.name === "grain") {
    cancelAnimationFrame(regrain);
    regrain = requestAnimationFrame(() => { clearTimeout(cutTimer); cutView = viewKey(); cutNow(); });
  } else redraw();
});
document.getElementById("count").textContent = `${new Intl.NumberFormat("en").format(species.length)} species`;
// a first drawing (grey) to see what is in view, then the first cut at once
colors = speciesColors();
draw();
cutView = viewKey();
clearTimeout(cutTimer);
cutNow();
loadNames().then(redraw);
