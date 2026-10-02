// WFO radial tree — a radial dendrogram on rank rings.
// One ring per rank present in the data, kingdom at the centre. Main ranks get
// MAIN_WEIGHT times the radial space of secondary ranks. Every taxon sits on
// its rank's ring; every tip gets an equal slice of the circle, so a clade's
// slice is proportional to its tips. Tips end on their own ring.

const DATA = "../data/";

const MAIN_RANKS = new Set(["kingdom", "phylum", "class", "order", "family", "genus", "species"]);
const MAIN_WEIGHT = 3;

const BLACK = "#000";
const GREY = "#999";
const LEADER = "#ddd";
const RING_MAIN = "#bbb";   // rings step back behind the tree
const RING_MINOR = "#e4e4e4";
// adjustable from the page's sliders (#controls): line width in px, and how
// many px of the rim are merged into one line
const settings = { lineWidth: 0.3, mergePx: 4 };
const GREY_LIGHT = 0;       // grey (0–255) of a merged line standing for one taxon
const GREY_DARK = 0;        // grey of the densest merged lines
const GREY_LEVELS = 16;     // shades between them
const LABEL_GAP = 16;       // px between the circle and the first label row
const ROW_GAP = 2;          // px between label rows
const LINE_HEIGHT = 1.2;    // line spacing within a label, × font size
const FONT_FAMILY = "system-ui, sans-serif";
const LABEL_SIZE = 9;       // px, every label
const LABEL_PAD = 4;        // px between a leader and its label
const LABEL_CLEAR = 16;     // px minimum between two labels in the same row
const EXTRA_ROWS = { phylum: 1 };   // extra blank rows above these groups
const SHOW_LABELS = false;  // rank labels below the circle (hidden for now)
const SHOW_RINGS = false;   // rank rings behind the tree (hidden for now)

async function load() {
  const inf = await (await fetch(DATA + "web_inf.json")).json();
  const buf = await (await fetch(DATA + "web_int.bin")).arrayBuffer();
  const col = (name, Type) => new Type(buf, inf.columns[name].offset, inf.count);
  return {
    inf,
    parent: col("parent", Int32Array),
    level: col("level", Uint8Array),
    nLeaves: col("n_leaves", Uint32Array),
  };
}

// Ranks present in the data, coarse → fine, with how many taxa each holds.
function presentRanks({ inf, level }) {
  const counts = new Uint32Array(inf.ranks.length + 1);
  for (const l of level) counts[l]++;
  return inf.ranks
    .map((name, l) => ({ name, level: l, count: counts[l], main: MAIN_RANKS.has(name) }))
    .filter((r) => r.count > 0);
}

// Radius of each ring as a fraction of the outer radius (kingdom = 0, last = 1).
function ringRadii(ranks) {
  const r = [0];
  for (let i = 1; i < ranks.length; i++) r.push(r[i - 1] + (ranks[i].main ? MAIN_WEIGHT : 1));
  const total = r[r.length - 1];
  return r.map((x) => x / total);
}

// Tree layout, independent of screen size: per node its angle (radians,
// clockwise from the top) and its ring index; per parent the angular span of
// its children. Rows are in tree order (parents first, each clade contiguous),
// so one pass suffices.
function treeLayout({ inf, parent, level, nLeaves }, ranks) {
  const n = inf.count;
  const ringOf = new Int16Array(inf.ranks.length + 1).fill(-1);
  ranks.forEach((rank, i) => (ringOf[rank.level] = i));

  const slot = (2 * Math.PI) / nLeaves[0];
  const start = new Float64Array(n);    // first tip index of the node's slice
  const next = new Float64Array(n);     // next free tip index for its children
  const theta = new Float64Array(n);
  const ring = new Int16Array(n);
  const childMin = new Float64Array(n).fill(Infinity);
  const childMax = new Float64Array(n).fill(-Infinity);
  const isLeaf = new Uint8Array(n).fill(1);

  for (let i = 0; i < n; i++) {
    const p = parent[i];
    if (p >= 0) {
      start[i] = next[p];
      next[p] += nLeaves[i];
      isLeaf[p] = 0;
    }
    next[i] = start[i];
    theta[i] = (start[i] + nLeaves[i] / 2) * slot - Math.PI / 2;
    ring[i] = ringOf[level[i]];
    if (p >= 0) {
      if (theta[i] < childMin[p]) childMin[p] = theta[i];
      if (theta[i] > childMax[p]) childMax[p] = theta[i];
    }
  }
  return { n, parent, theta, ring, childMin, childMax, isLeaf };
}

// The dendrogram: for each parent an arc on its ring spanning its children,
// and for each child a radial line from the parent's ring out to its own.
// Everything is opaque. Radial lines between the same two rings that fall in
// the same stretch of the rim (settings.mergePx wide) are merged into one line,
// whose grey darkens with the log of how many lines it stands for.
function drawTree(ctx, t, cx, cy, R, radii) {
  ctx.lineWidth = settings.lineWidth;
  const nRings = radii.length;
  const grey = (v) => `rgb(${v},${v},${v})`;

  // count radial lines per (parent ring, child ring, stretch of rim)
  const bins = Math.ceil((2 * Math.PI * R) / settings.mergePx);
  const counts = new Uint32Array(nRings * nRings * bins);
  for (let i = 0; i < t.n; i++) {
    const p = t.parent[i];
    if (p < 0) continue;
    const b = Math.min(bins - 1, Math.floor(((t.theta[i] + Math.PI / 2) / (2 * Math.PI)) * bins));
    counts[(t.ring[p] * nRings + t.ring[i]) * bins + b]++;
  }
  let max = 0;
  for (const c of counts) if (c > max) max = c;

  // arcs, in the lightest grey, underneath
  ctx.strokeStyle = grey(GREY_LIGHT);
  ctx.beginPath();
  for (let i = 0; i < t.n; i++) {
    if (t.isLeaf[i] || t.childMax[i] <= t.childMin[i]) continue;
    const r = radii[t.ring[i]] * R;
    ctx.moveTo(cx + r * Math.cos(t.childMin[i]), cy + r * Math.sin(t.childMin[i]));
    ctx.arc(cx, cy, r, t.childMin[i], t.childMax[i]);
  }
  ctx.stroke();

  // merged radial lines, batched by shade, lightest first so denser lines
  // sit on top
  const batches = Array.from({ length: GREY_LEVELS }, () => new Path2D());
  for (let k = 0; k < counts.length; k++) {
    const c = counts[k];
    if (!c) continue;
    const b = k % bins, pair = (k - b) / bins;
    const r0 = radii[Math.floor(pair / nRings)] * R, r1 = radii[pair % nRings] * R;
    const a = ((b + 0.5) / bins) * 2 * Math.PI - Math.PI / 2;
    const level = Math.min(GREY_LEVELS - 1, Math.floor((Math.log1p(c) / Math.log1p(max)) * GREY_LEVELS));
    const path = batches[level];
    path.moveTo(cx + r0 * Math.cos(a), cy + r0 * Math.sin(a));
    path.lineTo(cx + r1 * Math.cos(a), cy + r1 * Math.sin(a));
  }
  batches.forEach((path, level) => {
    ctx.strokeStyle = grey(Math.round(GREY_LIGHT + (GREY_DARK - GREY_LIGHT) * level / (GREY_LEVELS - 1)));
    ctx.stroke(path);
  });
}

// Measure each label ("rank count", one line) at full size.
function measureLabels(ctx, ranks) {
  return ranks.map((rank) => {
    const text = `${rank.name} ${rank.count.toLocaleString("en")}`;
    const size = LABEL_SIZE;
    ctx.font = `${size}px ${FONT_FAMILY}`;
    return { text, size, width: ctx.measureText(text).width, height: size * LINE_HEIGHT };
  });
}

// Label placement. Each main rank opens a group (it and the secondary ranks
// after it). Groups alternate between the right and left of the circle; each
// group is a staircase, one label below the previous, starting as high as it
// can without coming too close to a label already placed (the top row if
// possible).
// Returns per rank: its side (+1 right, -1 left) and its row.
function groupsOf(ranks) {
  const groups = [];
  ranks.forEach((rank, i) => {
    if (rank.main || i === 0) groups.push([]);
    groups[groups.length - 1].push(i);
  });
  return groups;
}

function labelSides(ranks) {
  const side = [];
  groupsOf(ranks).forEach((g, k) => g.forEach((i) => (side[i] = k % 2 === 0 ? 1 : -1)));
  return side;
}

// spans: [left, right] of each label in px, from its x and side
function labelRows(ranks, spans) {
  const row = [], placed = [];
  const clash = (i, r) => placed.some((p) => p.row === r &&
    spans[i][0] < p.span[1] + LABEL_CLEAR && spans[i][1] > p.span[0] - LABEL_CLEAR);
  for (const g of groupsOf(ranks)) {
    let start = 0;
    while (g.some((i, k) => clash(i, start + k))) start++;
    start += EXTRA_ROWS[ranks[g[0]].name] ?? 0;
    g.forEach((i, k) => { row[i] = start + k; placed.push({ row: start + k, span: spans[i] }); });
  }
  return row;
}

function draw(canvas, ranks, radii, tree) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  // The circle on top, the label rows below it.
  const margin = 24;
  const labels = measureLabels(ctx, ranks);
  const side = labelSides(ranks);
  // rows depend on label positions, which depend on the circle's size, which
  // depends on how many rows there are — settle it in a few passes
  let rows = 1, R, cx, xs, row;
  for (let pass = 0; pass < 4; pass++) {
    const band = SHOW_LABELS ? rows * (LABEL_SIZE * LINE_HEIGHT + ROW_GAP) : -LABEL_GAP;
    R = Math.min((h - band - LABEL_GAP) / 2 - margin, w / 2 - margin);
    cx = w / 2;
    // where each ring crosses the horizontal radius on its label's side
    xs = radii.map((r, i) => cx + side[i] * r * R);
    const spans = labels.map((lab, i) => side[i] > 0
      ? [xs[i] - LABEL_PAD - lab.width, xs[i] - LABEL_PAD]
      : [xs[i] + LABEL_PAD, xs[i] + LABEL_PAD + lab.width]);
    row = labelRows(ranks, spans);
    rows = Math.max(...row) + 1;
  }
  const band = SHOW_LABELS ? rows * (LABEL_SIZE * LINE_HEIGHT + ROW_GAP) : -LABEL_GAP;
  const cy = margin + R + Math.max(0, (h - band - LABEL_GAP - 2 * (R + margin)) / 2);
  const rowTop = (k) => cy + R + LABEL_GAP + k * (LABEL_SIZE * LINE_HEIGHT + ROW_GAP);

  if (SHOW_RINGS) ranks.forEach((rank, i) => {
    const r = radii[i] * R;
    ctx.strokeStyle = rank.main ? RING_MAIN : RING_MINOR;
    ctx.lineWidth = rank.main ? 1 : 0.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r === 0 ? 2 : r, 0, 2 * Math.PI);
    ctx.stroke();
  });

  drawTree(ctx, tree, cx, cy, R, radii);
  if (!SHOW_LABELS) return;

  // leaders first, from where each ring crosses the horizontal radius down to
  // its label's row …
  ctx.strokeStyle = LEADER;
  ctx.lineWidth = 0.5;
  ranks.forEach((rank, i) => {
    ctx.beginPath();
    ctx.moveTo(xs[i], cy);
    ctx.lineTo(xs[i], rowTop(row[i]) + labels[i].height / 2);
    ctx.stroke();
  });

  // … then the labels, on the centre side of their leader: right-aligned on
  // the right, left-aligned on the left; on a white backing so a leader
  // passing behind one does not run through its text
  ctx.textBaseline = "top";
  labels.forEach((lab, i) => {
    const right = side[i] > 0;
    const x = right ? xs[i] - LABEL_PAD : xs[i] + LABEL_PAD, y = rowTop(row[i]);
    ctx.textAlign = right ? "right" : "left";
    ctx.fillStyle = "#fff";
    ctx.fillRect((right ? x - lab.width : x) - 1, y - 1, lab.width + 2, lab.height + 1);
    ctx.font = `${lab.size}px ${FONT_FAMILY}`;
    ctx.fillStyle = ranks[i].main ? BLACK : GREY;
    ctx.fillText(lab.text, x, y);
  });
}

const data = await load();
const ranks = presentRanks(data);
const radii = ringRadii(ranks);
const tree = treeLayout(data, ranks);
const canvas = document.getElementById("tree");
const redraw = () => draw(canvas, ranks, radii, tree);
for (const key of Object.keys(settings)) {
  const input = document.getElementById(key);
  const output = document.querySelector(`output[for=${key}]`);
  input.value = settings[key];
  output.value = settings[key];
  input.addEventListener("input", () => {
    settings[key] = Number(input.value);
    output.value = input.value;
    requestAnimationFrame(redraw);
  });
}
redraw();
window.addEventListener("resize", redraw);
