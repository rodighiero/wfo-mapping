// WFO radial tree — step 1: the rank rings only.
// One ring per rank present in the data, kingdom at the centre. Main ranks get
// MAIN_WEIGHT times the radial space of secondary ranks.

const DATA = "../data/";

const MAIN_RANKS = new Set(["kingdom", "phylum", "class", "order", "family", "genus", "species"]);
const MAIN_WEIGHT = 3;

const BLACK = "#000";
const GREY = "#999";
const LEADER = "#ddd";
const LABEL_GAP = 16;       // px between the circle and the first label row
const ROW_GAP = 2;          // px between label rows
const LINE_HEIGHT = 1.2;    // line spacing within a label, × font size
const FONT_FAMILY = "system-ui, sans-serif";
const LABEL_SIZE = 9;       // px, every label
const LABEL_PAD = 4;        // px between a leader and its label
const LABEL_CLEAR = 16;     // px minimum between two labels in the same row
const EXTRA_ROWS = { phylum: 1 };   // extra blank rows above these groups

async function load() {
  const inf = await (await fetch(DATA + "web_inf.json")).json();
  const buf = await (await fetch(DATA + "web_int.bin")).arrayBuffer();
  const col = (name, Type) => new Type(buf, inf.columns[name].offset, inf.count);
  return {
    inf,
    parent: col("parent", Int32Array),
    level: col("level", Uint8Array),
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

function draw(canvas, ranks, radii) {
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
    const band = rows * (LABEL_SIZE * LINE_HEIGHT + ROW_GAP);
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
  const band = rows * (LABEL_SIZE * LINE_HEIGHT + ROW_GAP);
  const cy = margin + R + Math.max(0, (h - band - LABEL_GAP - 2 * (R + margin)) / 2);
  const rowTop = (k) => cy + R + LABEL_GAP + k * (LABEL_SIZE * LINE_HEIGHT + ROW_GAP);

  ranks.forEach((rank, i) => {
    const r = radii[i] * R;
    ctx.strokeStyle = rank.main ? BLACK : GREY;
    ctx.lineWidth = rank.main ? 1 : 0.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r === 0 ? 2 : r, 0, 2 * Math.PI);
    ctx.stroke();
  });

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
const canvas = document.getElementById("tree");
draw(canvas, ranks, radii);
window.addEventListener("resize", () => draw(canvas, ranks, radii));
