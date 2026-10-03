// WFO radial tree — a radial dendrogram on rank rings.
// One ring per rank present in the data, kingdom at the centre; main ranks get
// more radial space than secondary ones. Every taxon sits on its rank's ring;
// the circle is shared out by tips, so a clade's slice is proportional to its
// size. Clades too narrow to show are merged into bundles inside their parent,
// and gaps between clades mark the hierarchy (see treeLayout). Every parameter
// in `settings` can be changed from the control panel and redraws the page;
// "save settings" makes the current ones the defaults (web/settings.json).

const DATA = "../data/";

const settings = {
  lineWidth: 0.3,       // px, every tree line
  mainWeight: 3,        // radial space of a main rank, × a secondary one
  equalGaps: false,     // main-rank rings evenly spaced
  mergePx: 4,           // px of the rim a clade needs for its own branch
  lineClear: 0.5,       // least space between neighbouring lines, in merge widths
  gap: 0,               // gap between major groups, in merge widths
  gapSpread: 0.5,       // gap ratio from one main-rank level to the next
  showRings: false,     // rank rings behind the tree
  showLabels: false,    // rank labels below the circle
  mainRanks: new Set(["kingdom", "phylum", "class", "order", "family", "genus", "species"]),
};

// Sliders with `log` move in equal ratios, not equal steps, and round to two
// significant digits: as fine at 0.1 as at 100.
const CONTROLS = [
  { key: "lineWidth", label: "line width", min: 0.1, max: 3, step: 0.05 },
  { key: "mainWeight", label: "rank spacing", min: 1, max: 10, step: 0.5 },
  { key: "equalGaps", label: "equal main gaps" },
  { key: "mergePx", label: "merge width", min: 0.1, max: 100, log: true },
  { key: "lineClear", label: "line clearance", min: 0, max: 0.6, step: 0.05 },
  { key: "gap", label: "gap width", min: 0, max: 10, step: 0.1 },
  { key: "gapSpread", label: "gap spread", min: 0, max: 1, step: 0.01 },
  { key: "showRings", label: "rings" },
  { key: "showLabels", label: "labels" },
];
const LOG_STEPS = 1000;     // slider positions of a log control
const MAX_GAP_SHARE = 0.5;  // gaps take at most this share of the circle

const BLACK = "#000";       // every line and label
const RING_DASH = 12;       // px, the long segment of a ring's dash–dot pattern
const RING_GAP = 4;         // px between a segment and a dot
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
    nLeaves: col("n_leaves", Uint32Array),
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
// Each secondary rank adds one step and each main rank settings.mainWeight
// steps, so main rings with more secondary ranks between them lie further
// apart. With settings.equalGaps the main rings are evenly spaced instead,
// every gap as wide as the most crowded one needs: the steps stay the same
// everywhere, and the jump into the next main ring takes up the rest (at
// least settings.mainWeight steps).
function ringRadii(ranks) {
  const r = [0];
  if (settings.equalGaps) {
    const groups = groupsOf(ranks);   // a main rank and the secondary ones after it
    const gap = Math.max(0, ...groups.slice(0, -1).map((g) => g.length - 1)) + settings.mainWeight;
    groups.forEach((g, k) => g.forEach((i, j) => (r[i] = k * gap + j)));
  } else {
    for (let i = 1; i < ranks.length; i++) r.push(r[i - 1] + (ranks[i].main ? settings.mainWeight : 1));
  }
  const total = r[r.length - 1];
  return r.map((x) => x / total);
}

// The tree's fixed structure, computed once: per node its ring and the
// deepest ring in its subtree, its tips, and its children in order. Rows are
// in tree order (parents first, each clade contiguous); row 0 is the root.
function treeStructure({ inf, parent, level, nLeaves }, ranks) {
  const n = inf.count;
  const ringOf = new Int16Array(inf.ranks.length + 1).fill(-1);
  ranks.forEach((rank, i) => (ringOf[rank.level] = i));
  const ring = new Int16Array(n), maxRing = new Int16Array(n);
  const first = new Uint32Array(n + 1);   // children of i: kids[first[i]] … kids[first[i + 1] - 1]
  for (let i = 0; i < n; i++) {
    ring[i] = maxRing[i] = ringOf[level[i]];
    if (parent[i] >= 0) first[parent[i] + 1]++;
  }
  for (let i = 0; i < n; i++) first[i + 1] += first[i];
  const kids = new Uint32Array(first[n]), fill = first.slice(0, n);
  for (let i = 0; i < n; i++) if (parent[i] >= 0) kids[fill[parent[i]]++] = i;
  // children come after their parent, so walking backwards completes each
  // subtree before its root
  for (let i = n - 1; i >= 0; i--) {
    const p = parent[i];
    if (p >= 0 && maxRing[i] > maxRing[p]) maxRing[p] = maxRing[i];
  }
  return { ring, maxRing, tips: nLeaves, first, kids };
}

// Tree layout for an outer radius of R px: the lines and arcs to draw, with
// angles in radians clockwise from the top.
//  - Merging: a clade gets its own branch (a line out to its ring, an arc
//    over its children) when its tips cover at least settings.mergePx of the
//    rim. A parent's narrower children are merged, in order, into bundles
//    about that wide, each drawn as one line from the parent's ring out to
//    the deepest ring it reaches. Merging never crosses a clade's edge, so
//    the hierarchy stays readable however much is merged. Lines are never
//    snapped or joined across clades: every line is one parent→child edge and
//    every arc spans only its own children, so the drawing stays a tree when
//    zoomed in. The width is in screen px: a bigger screen shows more detail
//    at the same density.
//  - Gaps: neighbouring clades are kept apart by empty space (never two
//    bundles), as wide as where they split: settings.gap merge widths where
//    they split above the second main rank (between the major groups, with
//    the default main ranks), and settings.gapSpread times as much at each
//    main rank further out (0: only between major groups; 1: all equal). A
//    gap narrower than one merge width hardly shows. Gaps take at most
//    MAX_GAP_SHARE of the circle; beyond it they all shrink alike.
//  - Clearance: lines of different clades can fall side by side (a small
//    bundle at the end of one clade, another at the start of the next), so
//    each bundle's line is kept at least settings.lineClear merge widths of
//    the rim from the one before it, and the last from the first across the
//    top. The room this takes comes out of the tips' share: 2–3% of the
//    circle at 0.25, 5–12% at 0.5. It stops at 0.6: bundles are themselves
//    about one merge width wide, and the room taken narrows them, so further
//    on every bundle needs room and the clearance runs away (spacing lines a
//    merge width apart is the merge width's job).
function treeLayout(t, ranks, R) {
  R = Math.max(R, 1);
  let main = -1;
  const depth = ranks.map((rank) => Math.max(0, rank.main ? ++main : main));
  const weight = (node) => settings.gapSpread ** depth[t.ring[node]];
  const circle = 2 * Math.PI * R;
  // gaps' share of the circle, from the sum of their weights
  const shareOf = (total) => Math.min(MAX_GAP_SHARE, (total * settings.gap * settings.mergePx) / circle);

  // Walk the clades wide enough for a branch, depth first, writing the order
  // of clades, bundles and gaps; angles follow once all gaps are known.
  // Which clades are wide enough depends on the room the gaps leave, which
  // depends on how many gaps there are: a first walk on the whole circle
  // finds the gaps, a second one walks the room they leave (it has no more
  // gaps than the first, so its clades stay at least settings.mergePx wide,
  // less the little the clearance takes).
  let ops, gapTotal;   // ops: { open: node } | { close: node } | { gap: node } | bundle
  const walk = (minTips) => {
    ops = [];
    gapTotal = weight(0);   // the gap at the top, half each side of it
    visit(0, minTips);
  };
  const visit = (x, minTips) => {
    ops.push({ open: x });
    let placed = false;              // something already placed under x
    let filling = null, full = null; // bundle being filled, last full one of this run
    const place = (op) => {
      if (placed) { ops.push({ gap: x }); gapTotal += weight(x); }
      placed = true;
      if (op) ops.push(op);
    };
    const endRun = () => {
      if (filling && full) { full.tips += filling.tips; full.to = Math.max(full.to, filling.to); }
      else if (filling) place(filling);
      filling = full = null;
    };
    for (let k = t.first[x]; k < t.first[x + 1]; k++) {
      const c = t.kids[k];
      if (t.tips[c] >= minTips) {
        endRun();
        place(null);
        visit(c, minTips);
        continue;
      }
      filling ??= { tips: 0, from: t.ring[x], to: 0 };
      filling.tips += t.tips[c];
      filling.to = Math.max(filling.to, t.maxRing[c]);
      if (filling.tips >= minTips) {
        if (full) ops.push(filling); else place(filling);
        full = filling;
        filling = null;
      }
    }
    endRun();
    ops.push({ close: x });
  };
  const minTipsFor = (share) => (settings.mergePx * t.tips[0]) / ((1 - share) * circle);
  walk(minTipsFor(0));
  walk(minTipsFor(shareOf(gapTotal)));
  const share = shareOf(gapTotal);
  const room = (1 - share) * 2 * Math.PI;   // the tips' share, clearance included
  const gapAngle = (share * 2 * Math.PI) / gapTotal;
  const clear = (settings.lineClear * settings.mergePx) / R;

  // Angles for a given angle per tip; `pad` is the clearance it added.
  const lay = (tipAngle) => {
    const lines = [];   // [angle, from ring, to ring]
    const arcs = [];    // [ring, from angle, to angle]
    const open = [];    // enclosing clades: { node, start, first, last }
    const line = (a, from, to) => {  // a child line, also reaching its parent's arc
      lines.push([a, from, to]);
      const p = open[open.length - 1];
      if (!p) return;
      p.first ??= a;
      p.last = a;
    };
    const top = (weight(0) * gapAngle) / 2;   // half the gap at the top
    let cursor = top, first = null, last = -Infinity, pad = 0;
    // move the cursor on until a line in the middle of the next `span` keeps
    // clear of the last bundle's line; the room goes before the clades that
    // start here, not inside them, or their lines would no longer meet their
    // children
    const keepClear = (span) => {
      const shift = last + clear - (cursor + span / 2);
      if (shift > 0) {
        for (let k = open.length - 1; k >= 0 && open[k].start === cursor; k--) open[k].start += shift;
        cursor += shift;
        pad += shift;
      }
      last = cursor + span / 2;
      first ??= last;
    };
    for (const op of ops) {
      if (op.open !== undefined) {
        const leaf = t.first[op.open] === t.first[op.open + 1];
        if (leaf) keepClear(t.tips[op.open] * tipAngle);
        open.push({ node: op.open, start: cursor, first: null, last: null });
        if (leaf) cursor += t.tips[op.open] * tipAngle;
      } else if (op.close !== undefined) {
        const c = open.pop();
        if (c.last > c.first) arcs.push([t.ring[c.node], c.first, c.last]);
        if (open.length) line((c.start + cursor) / 2, t.ring[open[open.length - 1].node], t.ring[c.node]);
      } else if (op.gap !== undefined) {
        cursor += weight(op.gap) * gapAngle;
      } else {
        const span = op.tips * tipAngle;
        keepClear(span);
        line(cursor + span / 2, op.from, op.to);
        cursor += span;
      }
    }
    // the first and last lines meet across the top: if they are too close,
    // widen the top by what is missing, half on each side of it
    const short = clear - (first + cursor + top - last);
    if (short > 0) {
      pad += short;
      for (const l of lines) l[0] += short / 2;
      for (const a of arcs) { a[1] += short / 2; a[2] += short / 2; }
    }
    return { lines, arcs, pad };
  };
  // the clearance comes out of the tips' share, which changes how much
  // clearance is needed: repeat until a pass needs the clearance it was given
  // (each pass cuts the difference about fifteenfold), so the circle closes.
  // Clearance takes at most half the tips' share; only a circle a few merge
  // widths round needs more, and its layout then runs past the top.
  let pad = 0, layout;
  for (let pass = 0; pass < 10; pass++) {
    layout = lay(Math.max(room - pad, room / 2) / t.tips[0]);
    if (Math.abs(layout.pad - pad) < 1e-7) break;
    pad = layout.pad;
  }
  return { lines: layout.lines, arcs: layout.arcs };
}

// The dendrogram: every line and arc of the layout, in one stroke.
function drawTree(ctx, { lines, arcs }, cx, cy, R, radii) {
  const turn = -Math.PI / 2;   // the circle starts at the top
  const at = (r, a) => [cx + r * Math.cos(a + turn), cy + r * Math.sin(a + turn)];
  ctx.lineWidth = settings.lineWidth / view.k;
  ctx.strokeStyle = BLACK;
  ctx.beginPath();
  for (const [ring, from, to] of arcs) {
    const r = radii[ring] * R;
    ctx.moveTo(...at(r, from));
    ctx.arc(cx, cy, r, from + turn, to + turn);
  }
  for (const [a, from, to] of lines) {
    ctx.moveTo(...at(radii[from] * R, a));
    ctx.lineTo(...at(radii[to] * R, a));
  }
  ctx.stroke();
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

// Zoom and pan: screen = world * k + (x, y). Lines keep their on-screen width
// at any zoom, so zooming in separates them instead of thickening them.
const view = { k: 1, x: 0, y: 0 };

function draw(canvas, ranks, radii, structure) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.setTransform(dpr * view.k, 0, 0, dpr * view.k, dpr * view.x, dpr * view.y);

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
    ctx.strokeStyle = BLACK;
    ctx.lineWidth = (rank.main ? 1 : 0.5) / view.k;
    // segment, gap, square dot (as long as the line is wide), gap
    ctx.setLineDash([RING_DASH / view.k, RING_GAP / view.k, ctx.lineWidth, RING_GAP / view.k]);
    // a polygon, not ctx.arc: Safari Technology Preview ignores the dash on arcs
    // a side every 2px, and when zoomed in enough sides that the polygon stays
    // within a quarter pixel of the circle on screen
    const rr = r === 0 ? 2 : r;
    const steps = Math.max(32, Math.ceil(Math.PI * rr), Math.ceil(2 * Math.PI * Math.sqrt(rr * view.k / 2)));
    ctx.beginPath();
    for (let k = 0; k <= steps; k++) {
      const a = (k / steps) * 2 * Math.PI;
      ctx.lineTo(cx + rr * Math.cos(a), cy + rr * Math.sin(a));
    }
    ctx.stroke();
    ctx.setLineDash([]);
  });

  drawTree(ctx, treeLayout(structure, ranks, R), cx, cy, R, radii);
  if (!settings.showLabels) return;

  // leaders first, from where each ring crosses the horizontal radius down to
  // its label's row …
  ctx.strokeStyle = BLACK;
  ctx.lineWidth = 0.5 / view.k;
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
    ctx.fillStyle = BLACK;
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
    if (c.min === undefined) {
      input = document.createElement("input");
      input.type = "checkbox";
      input.checked = settings[c.key];
      input.addEventListener("change", () => { settings[c.key] = input.checked; onChange(); });
    } else {
      input = document.createElement("input");
      input.type = "range";
      let toValue = (s) => s;
      if (c.log) {
        const ratio = Math.log(c.max / c.min);
        toValue = (s) => Number((c.min * Math.exp((s / LOG_STEPS) * ratio)).toPrecision(2));
        const s = Math.round((Math.log(settings[c.key] / c.min) / ratio) * LOG_STEPS);
        Object.assign(input, { min: 0, max: LOG_STEPS, step: 1, value: s });
      } else {
        Object.assign(input, { min: c.min, max: c.max, step: c.step, value: settings[c.key] });
      }
      output = document.createElement("output");
      output.value = settings[c.key];
      input.addEventListener("input", () => {
        settings[c.key] = toValue(Number(input.value));
        output.value = settings[c.key];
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

  const save = document.createElement("button");
  save.textContent = "save settings";
  save.addEventListener("click", async () => {
    save.textContent = (await saveSettings()) ? "saved as default" : "downloaded";
    setTimeout(() => (save.textContent = "save settings"), 1500);
  });
  panel.append(save);
}

// Defaults saved from the panel, if any: web/settings.json overrides the
// values in `settings`; keys it lacks keep theirs, keys `settings` lacks are
// ignored.
async function loadSettings() {
  let saved;
  try {
    const response = await fetch("settings.json");
    if (!response.ok) return;
    saved = await response.json();
  } catch {
    return;
  }
  for (const [key, value] of Object.entries(saved)) {
    if (!(key in settings)) continue;
    settings[key] = key === "mainRanks" ? new Set(value) : value;
  }
}

// Save the current settings as the page's defaults, through serve.py. Without
// it (a plain static server), download them as JSON instead, named with the
// time they were saved. Returns whether they became the defaults.
async function saveSettings() {
  const json = JSON.stringify({ ...settings, mainRanks: [...settings.mainRanks] }, null, 2);
  try {
    const response = await fetch("/settings", { method: "POST", body: json });
    if (response.ok) return true;
  } catch {}
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([json + "\n"], { type: "application/json" }));
  a.download = `wfo-settings-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return false;
}

await loadSettings();
const data = await load();
const canvas = document.getElementById("tree");
const structure = treeStructure(data, presentRanks(data));
let pending = false;
const update = () => {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    const ranks = presentRanks(data);
    draw(canvas, ranks, ringRadii(ranks), structure);
  });
};
buildControls(document.getElementById("controls"), presentRanks(data), update);
update();
window.addEventListener("resize", update);

// Two-finger scroll or pinch zooms around the pointer, dragging pans,
// double-click resets. Chrome and Firefox report a pinch as a wheel event with
// ctrlKey set; Safari sends its own gesture events, so while one is under way
// its wheel events are ignored to keep from zooming twice.
function zoomAt(px, py, factor) {
  const k = Math.min(200, Math.max(1, view.k * factor));
  view.x = px - (px - view.x) * (k / view.k);
  view.y = py - (py - view.y) * (k / view.k);
  view.k = k;
  if (k === 1) view.x = view.y = 0;
  update();
}
let gesture = null;
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  if (gesture !== null) return;
  // a pinch moves in small steps, a scroll in large ones
  zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY / (e.ctrlKey ? 100 : 400)));
}, { passive: false });
canvas.addEventListener("gesturestart", (e) => { e.preventDefault(); gesture = 1; });
canvas.addEventListener("gesturechange", (e) => {
  e.preventDefault();
  zoomAt(e.clientX, e.clientY, e.scale / gesture);
  gesture = e.scale;
});
canvas.addEventListener("gestureend", (e) => { e.preventDefault(); gesture = null; });
canvas.addEventListener("pointerdown", (e) => {
  if (view.k === 1) return;
  canvas.setPointerCapture(e.pointerId);
  const move = (m) => { view.x += m.movementX; view.y += m.movementY; update(); };
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", () => canvas.removeEventListener("pointermove", move), { once: true });
});
canvas.addEventListener("dblclick", () => { view.k = 1; view.x = view.y = 0; update(); });
