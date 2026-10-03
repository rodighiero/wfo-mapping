// WFO radial tree — a radial dendrogram on rank rings.
// One ring per rank present in the data, kingdom at the centre; main ranks get
// more radial space than secondary ones. Every taxon sits on its rank's ring;
// the circle is shared out by tips (or species), so a clade's slice is
// proportional to its size. Tips end on their own ring. Every parameter in
// `settings` can be changed from the control panel and redraws the page.

const DATA = "../data/";

const settings = {
  lineWidth: 0.3,       // px, every tree line
  mergePx: 4,           // px of the rim whose radial lines merge into one
  mainWeight: 3,        // radial space of a main rank, × a secondary one
  rotation: 0,          // degrees clockwise; 0 = the circle starts at the top
  groupGap: 0,          // degrees of empty wedge between major groups
  sizeBy: "tips",       // share of the circle: "tips" or "species"
  connection: "elbow",  // "elbow" (arc + radial line) or "straight"
  greyLight: 0,         // grey (0–255) of a merged line standing for one taxon
  greyDark: 0,          // grey of the densest merged lines
  greyLevels: 16,       // shades between them
  showRings: false,     // rank rings behind the tree
  showLabels: false,    // rank labels below the circle
  mainRanks: new Set(["kingdom", "phylum", "class", "order", "family", "genus", "species"]),
};

const CONTROLS = [
  { key: "lineWidth", label: "line width", min: 0.1, max: 3, step: 0.05 },
  { key: "mergePx", label: "merge width", min: 0.25, max: 60, step: 0.25 },
  { key: "mainWeight", label: "main-rank spacing", min: 1, max: 10, step: 0.5 },
  { key: "rotation", label: "rotation °", min: 0, max: 359, step: 1 },
  { key: "groupGap", label: "group gap °", min: 0, max: 10, step: 0.25 },
  { key: "greyLight", label: "grey, sparse", min: 0, max: 255, step: 1 },
  { key: "greyDark", label: "grey, dense", min: 0, max: 255, step: 1 },
  { key: "greyLevels", label: "grey steps", min: 2, max: 64, step: 1 },
  { key: "sizeBy", label: "slice by", options: ["tips", "species"] },
  { key: "connection", label: "connections", options: ["elbow", "straight"] },
  { key: "showRings", label: "rings" },
  { key: "showLabels", label: "labels" },
];

const BLACK = "#000";
const GREY = "#999";
const LEADER = "#ddd";
const RING_MAIN = "#bbb";   // rings step back behind the tree
const RING_MINOR = "#e4e4e4";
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
    group: col("group", Uint8Array),
    nLeaves: col("n_leaves", Uint32Array),
    nSpecies: col("n_species", Uint32Array),
  };
}

// Ranks present in the data, coarse → fine, with how many taxa each holds.
function presentRanks({ inf, level }) {
  const counts = new Uint32Array(inf.ranks.length + 1);
  for (const l of level) counts[l]++;
  return inf.ranks
    .map((name, l) => ({ name, level: l, count: counts[l], main: settings.mainRanks.has(name) }))
    .filter((r) => r.count > 0);
}

// Radius of each ring as a fraction of the outer radius (kingdom = 0, last = 1).
function ringRadii(ranks) {
  const r = [0];
  for (let i = 1; i < ranks.length; i++) r.push(r[i - 1] + (ranks[i].main ? settings.mainWeight : 1));
  const total = r[r.length - 1];
  return r.map((x) => x / total);
}

// Tree layout, independent of screen size: per node its angle (radians,
// clockwise from the circle's start, in [0, 2π)) and its ring index; per
// parent the angular span of its children. Rows are in tree order (parents
// first, each clade contiguous).
//  - Each child gets a share of its parent's slice proportional to its weight
//    (tips or species); children that all weigh 0 share equally.
//  - With a group gap, each major group's slice is shifted to leave an empty
//    wedge between groups; nodes above the groups (Plantae, subkingdoms) sit
//    midway over their children.
function treeLayout({ inf, parent, level, group, nLeaves, nSpecies }, ranks) {
  const n = inf.count;
  const ringOf = new Int16Array(inf.ranks.length + 1).fill(-1);
  ranks.forEach((rank, i) => (ringOf[rank.level] = i));
  const weight = settings.sizeBy === "species" ? nSpecies : nLeaves;

  const kids = new Uint32Array(n), sumW = new Float64Array(n);
  const groupOrd = new Int16Array(n).fill(-1), ordOf = new Map();
  for (let i = 0; i < n; i++) {
    const p = parent[i];
    if (p >= 0) { kids[p]++; sumW[p] += weight[i]; }
    if (group[i] !== inf.no_group) {
      if (!ordOf.has(group[i])) ordOf.set(group[i], ordOf.size);
      groupOrd[i] = ordOf.get(group[i]);
    }
  }
  const gap = (settings.groupGap * Math.PI) / 180;
  const usable = Math.max(0, 2 * Math.PI - gap * ordOf.size);

  const start = new Float64Array(n), span = new Float64Array(n), next = new Float64Array(n);
  const theta = new Float64Array(n), ring = new Int16Array(n);
  span[0] = usable;
  for (let i = 0; i < n; i++) {
    const p = parent[i];
    if (p >= 0) {
      span[i] = span[p] * (sumW[p] > 0 ? weight[i] / sumW[p] : 1 / kids[p]);
      start[i] = next[p];
      next[p] += span[i];
    }
    next[i] = start[i];
    ring[i] = ringOf[level[i]];
    if (groupOrd[i] >= 0) theta[i] = start[i] + span[i] / 2 + gap * (groupOrd[i] + 0.5);
  }

  // children come after their parent, so walking backwards completes each
  // node's children before the node itself
  const childMin = new Float64Array(n).fill(Infinity);
  const childMax = new Float64Array(n).fill(-Infinity);
  for (let i = n - 1; i >= 0; i--) {
    if (groupOrd[i] < 0 && kids[i]) theta[i] = (childMin[i] + childMax[i]) / 2;
    const p = parent[i];
    if (p >= 0) {
      if (theta[i] < childMin[p]) childMin[p] = theta[i];
      if (theta[i] > childMax[p]) childMax[p] = theta[i];
    }
  }
  return { n, parent, theta, ring, childMin, childMax, kids };
}

// The dendrogram. Elbow: for each parent an arc on its ring spanning its
// children, and for each child a radial line from the parent's ring out to its
// own. Straight: a line from the parent's point to each child's point.
// Lines that fall in the same stretch of the rim (settings.mergePx wide) and
// join the same rings (elbow) or leave the same parent (straight) are merged
// into one, whose grey darkens with the log of how many lines it stands for.
function drawTree(ctx, t, cx, cy, R, radii) {
  ctx.lineWidth = settings.lineWidth;
  const nRings = radii.length;
  const grey = (v) => `rgb(${v},${v},${v})`;
  const turn = -Math.PI / 2 + (settings.rotation * Math.PI) / 180;
  const at = (r, a) => [cx + r * Math.cos(a + turn), cy + r * Math.sin(a + turn)];
  const elbow = settings.connection === "elbow";

  // count lines per merge key: elbow (parent ring, child ring, bin);
  // straight (parent, child ring, bin)
  const bins = Math.ceil((2 * Math.PI * R) / settings.mergePx);
  const counts = new Map();
  for (let i = 0; i < t.n; i++) {
    const p = t.parent[i];
    if (p < 0) continue;
    const b = Math.min(bins - 1, Math.floor((t.theta[i] / (2 * Math.PI)) * bins));
    const key = ((elbow ? t.ring[p] : p) * nRings + t.ring[i]) * bins + b;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let max = 1;
  for (const c of counts.values()) if (c > max) max = c;
  const shade = (c) => {
    const levels = settings.greyLevels;
    const level = Math.min(levels - 1, Math.floor((Math.log1p(c) / Math.log1p(max)) * levels));
    return Math.round(settings.greyLight + (settings.greyDark - settings.greyLight) * level / (levels - 1));
  };

  // arcs, in the sparse grey, underneath
  if (elbow) {
    ctx.strokeStyle = grey(settings.greyLight);
    ctx.beginPath();
    for (let i = 0; i < t.n; i++) {
      if (!t.kids[i] || t.childMax[i] <= t.childMin[i]) continue;
      const r = radii[t.ring[i]] * R;
      ctx.moveTo(...at(r, t.childMin[i]));
      ctx.arc(cx, cy, r, t.childMin[i] + turn, t.childMax[i] + turn);
    }
    ctx.stroke();
  }

  // merged lines, batched by shade; lightest first so denser lines sit on top
  const batches = new Map();
  for (const [key, c] of counts) {
    const b = key % bins, rest = (key - b) / bins;
    const childRing = rest % nRings, first = (rest - childRing) / nRings;
    const a = ((b + 0.5) / bins) * 2 * Math.PI;
    const r1 = radii[childRing] * R;
    const from = elbow ? at(radii[first] * R, a) : at(radii[t.ring[first]] * R, t.theta[first]);
    const v = shade(c);
    if (!batches.has(v)) batches.set(v, new Path2D());
    const path = batches.get(v);
    path.moveTo(...from);
    path.lineTo(...at(r1, a));
  }
  [...batches.keys()].sort((x, y) => y - x).forEach((v) => {
    ctx.strokeStyle = grey(v);
    ctx.stroke(batches.get(v));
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
  const bandOf = (rows) => settings.showLabels ? rows * (LABEL_SIZE * LINE_HEIGHT + ROW_GAP) : -LABEL_GAP;
  // rows depend on label positions, which depend on the circle's size, which
  // depends on how many rows there are — settle it in a few passes
  let rows = 1, R, cx, xs, row;
  for (let pass = 0; pass < 4; pass++) {
    R = Math.min((h - bandOf(rows) - LABEL_GAP) / 2 - margin, w / 2 - margin);
    cx = w / 2;
    // where each ring crosses the horizontal radius on its label's side
    xs = radii.map((r, i) => cx + side[i] * r * R);
    const spans = labels.map((lab, i) => side[i] > 0
      ? [xs[i] - LABEL_PAD - lab.width, xs[i] - LABEL_PAD]
      : [xs[i] + LABEL_PAD, xs[i] + LABEL_PAD + lab.width]);
    row = labelRows(ranks, spans);
    rows = Math.max(...row) + 1;
  }
  const band = bandOf(rows);
  const cy = margin + R + Math.max(0, (h - band - LABEL_GAP - 2 * (R + margin)) / 2);
  const rowTop = (k) => cy + R + LABEL_GAP + k * (LABEL_SIZE * LINE_HEIGHT + ROW_GAP);

  if (settings.showRings) ranks.forEach((rank, i) => {
    const r = radii[i] * R;
    ctx.strokeStyle = rank.main ? RING_MAIN : RING_MINOR;
    ctx.lineWidth = rank.main ? 1 : 0.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r === 0 ? 2 : r, 0, 2 * Math.PI);
    ctx.stroke();
  });

  drawTree(ctx, tree, cx, cy, R, radii);
  if (!settings.showLabels) return;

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

// The control panel: one row per entry in CONTROLS, then a checkbox per rank
// present in the data for which ranks count as main.
function buildControls(panel, allRanks, onChange) {
  const add = (labelText, input, output) => {
    const label = document.createElement("label");
    label.textContent = labelText;
    label.htmlFor = input.id;
    panel.append(label, input, output ?? document.createElement("span"));
  };
  for (const c of CONTROLS) {
    let input, output;
    if (c.options) {
      input = document.createElement("select");
      for (const o of c.options) input.add(new Option(o, o, false, settings[c.key] === o));
      input.addEventListener("change", () => { settings[c.key] = input.value; onChange(); });
    } else if (c.min === undefined) {
      input = document.createElement("input");
      input.type = "checkbox";
      input.checked = settings[c.key];
      input.addEventListener("change", () => { settings[c.key] = input.checked; onChange(); });
    } else {
      input = document.createElement("input");
      input.type = "range";
      Object.assign(input, { min: c.min, max: c.max, step: c.step, value: settings[c.key] });
      output = document.createElement("output");
      output.value = settings[c.key];
      input.addEventListener("input", () => {
        settings[c.key] = Number(input.value);
        output.value = input.value;
        onChange();
      });
    }
    input.id = c.key;
    add(c.label, input, output);
  }

  const details = document.createElement("details");
  details.innerHTML = "<summary>main ranks</summary>";
  for (const rank of allRanks) {
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = settings.mainRanks.has(rank.name);
    box.addEventListener("change", () => {
      if (box.checked) settings.mainRanks.add(rank.name);
      else settings.mainRanks.delete(rank.name);
      onChange();
    });
    label.append(box, ` ${rank.name} ${rank.count.toLocaleString("en")}`);
    details.append(label);
  }
  panel.append(details);
}

const data = await load();
const canvas = document.getElementById("tree");
let ranks, radii, tree;
let pending = false;
const update = () => {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    ranks = presentRanks(data);
    radii = ringRadii(ranks);
    tree = treeLayout(data, ranks);
    draw(canvas, ranks, radii, tree);
  });
};
buildControls(document.getElementById("controls"), presentRanks(data), update);
update();
window.addEventListener("resize", update);
