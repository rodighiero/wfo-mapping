// WFO radial tree — a radial dendrogram on rank rings.
// One ring per rank present in the data, kingdom at the centre, spaced in one
// of several ways (see ringRadii). Every taxon sits on its rank's ring;
// the circle is shared out by tips, so a clade's slice is proportional to its
// size. Clades too narrow to show are merged into bundles inside their parent,
// and gaps between clades mark the hierarchy (see treeLayout). Every parameter
// in `settings` can be changed from the control panel, and which ranks are
// main by clicking their labels in the caption; each change redraws the page.
// "save settings" makes the current ones the defaults (web/settings.json).

const DATA = "../data/";

// The main ranks of botanical nomenclature: the default main ranks, and the
// ones set in bold in the caption whichever are chosen.
const MAIN_RANKS = ["kingdom", "phylum", "class", "order", "family", "genus", "species"];

const settings = {
  lineWidth: 0.3,       // px, every tree line
  rankWidth: 0.5,       // px, every ring and leader
  mainWeight: 3,        // radial space of a main rank, × a secondary one
  ringSpacing: "rank",  // how the rings are spaced: one of RING_SPACINGS
  gapGrowth: 1.25,      // "growing": each main gap × this, going out
  secondaryShare: 0.2,  // "main": share of each main gap the secondary ranks take
  mergePx: 4,           // px of the rim a clade needs for its own branch
  lineClear: 0.5,       // least space between neighbouring lines, in merge widths
  gap: 0,               // gap between major groups, in merge widths
  gapSpread: 0.5,       // gap ratio from one main-rank level to the next
  showTree: true,       // the tree layer: the dendrogram's lines and arcs
  showRanks: true,      // the ranks layer: rings, leaders and caption
  mainRanks: new Set(MAIN_RANKS),
};

// The ways to space the rings, [value, label] (see ringRadii).
const RING_SPACINGS = [
  ["rank", "by rank"],
  ["equal", "equal main gaps"],
  ["growing", "growing main gaps"],
  ["main", "main ranks only"],
  ["usage", "by usage"],
  ["area", "equal area"],
];

// A control with `options` is a row of radio buttons, with `min` a slider,
// else a checkbox.
// Sliders with `log` move in equal ratios, not equal steps, and round to two
// significant digits: as fine at 0.1 as at 100. A control with `when` is
// greyed out while the current settings make no use of it.
const spacing = (...ways) => () => ways.includes(settings.ringSpacing);
const CONTROLS = [
  { key: "lineWidth", label: "line width", min: 0.1, max: 3, step: 0.05 },
  { key: "rankWidth", label: "rank line width", min: 0.01, max: 0.5, log: true },
  { key: "ringSpacing", label: "ring spacing", options: RING_SPACINGS },
  { key: "mainWeight", label: "rank spacing", min: 1, max: 10, step: 0.5,
    when: spacing("rank", "equal", "growing", "usage", "area") },
  { key: "gapGrowth", label: "gap growth", min: 0.5, max: 2, log: true, when: spacing("growing") },
  { key: "secondaryShare", label: "secondary share", min: 0.05, max: 0.9, step: 0.05, when: spacing("main") },
  { key: "mergePx", label: "merge width", min: 0.1, max: 100, log: true },
  { key: "lineClear", label: "line clearance", min: 0, max: 0.6, step: 0.05 },
  { key: "gap", label: "gap width", min: 0, max: 10, step: 0.1 },
  { key: "gapSpread", label: "gap spread", min: 0, max: 1, step: 0.01 },
  { key: "showTree", label: "tree" },
  { key: "showRanks", label: "ranks" },
];
const LOG_STEPS = 1000;     // slider positions of a log control
const MAX_GAP_SHARE = 0.5;  // gaps take at most this share of the circle

const BLACK = "#000";       // the tree and the caption
const RANK_COLOR = "#ccc";  // rings and leaders, light grey
const LABEL_GAP = 16;       // px between the circle and the caption
const ROW_GAP = 2;          // px between label rows
const LINE_HEIGHT = 1.2;    // line spacing within a label, × font size
const FONT_FAMILY = "system-ui, sans-serif";
const LABEL_SIZE = 9;       // px, every label
const LABEL_PAD = 4;        // px between a leader and its label
const LABEL_BOX = 7;        // px, side of the main-rank box that opens a label
const LABEL_INDENT = 10;    // px, indent of a label that is not one of MAIN_RANKS
const BOX_PAD = 3;          // px between the box and the label's text

// The tree's columns. The two files are written one after the other, so a
// page loaded in between, or from a stale cache, could pair a new binary with
// an old index and misread every column: refuse a binary of the wrong size.
async function load() {
  const get = (file) => fetch(DATA + file, { cache: "no-store" });
  const inf = await (await get("web_inf.json")).json();
  const buf = await (await get("web_int.bin")).arrayBuffer();
  const bytes = { int8: 1, uint8: 1, int16: 2, uint16: 2, int32: 4, uint32: 4 };
  const size = Math.max(...Object.values(inf.columns).map((c) => c.offset + inf.count * bytes[c.type]));
  if (buf.byteLength !== size) {
    const message = `data/web_int.bin is ${buf.byteLength} bytes, web_inf.json expects ${size}: reload the page`;
    document.body.prepend(Object.assign(document.createElement("p"), { textContent: message }));
    throw new Error(message);
  }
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

// Radius of each ring as a fraction of the outer radius (kingdom = 0, last = 1),
// by settings.ringSpacing. A group is a main rank and the secondary ranks
// after it (see groupsOf); a step is the space of one secondary rank.
//  - "rank": each secondary rank adds one step and each main rank
//    settings.mainWeight steps, so main rings with more secondary ranks
//    between them lie further apart.
//  - "equal": main rings evenly spaced, every gap as wide as the most crowded
//    one needs; the steps stay the same everywhere, and the jump into the
//    next main ring takes up the rest (at least settings.mainWeight steps).
//  - "growing": as "equal", but each gap, steps included, is
//    settings.gapGrowth times the one before it (> 1: wider going out).
//  - "main": main rings evenly spaced; the secondary rings share the first
//    settings.secondaryShare of the gap after their main ring, evenly.
//  - "usage": as "rank", but a secondary rank's step grows with how many
//    taxa it holds, on a log scale (the most used one: one full step), so
//    rarely used ranks nearly merge with their neighbours.
//  - "area": as "rank", then each radius is the square root of its place, so
//    every step covers the same area of the disc, not the same distance.
function ringRadii(ranks) {
  const groups = groupsOf(ranks);
  const w = settings.mainWeight;
  const additive = (step) => {
    const r = [0];
    for (let i = 1; i < ranks.length; i++) r.push(r[i - 1] + (ranks[i].main ? w : step(i)));
    return r;
  };
  let r;
  switch (settings.ringSpacing) {
    case "equal":
    case "growing": {
      const q = settings.ringSpacing === "growing" ? settings.gapGrowth : 1;
      const steps = Math.max(0, ...groups.slice(0, -1).map((g) => g.length - 1)) + w;   // a gap
      r = [];
      let start = 0;
      groups.forEach((g, k) => {
        const unit = q ** k;
        g.forEach((i, j) => (r[i] = start + j * unit));
        start += steps * unit;
      });
      break;
    }
    case "main":
      r = [];
      groups.forEach((g, k) => g.forEach((i, j) => (r[i] = k + (j / Math.max(1, g.length - 1)) * settings.secondaryShare)));
      break;
    case "usage": {
      const top = Math.log1p(Math.max(1, ...ranks.filter((rank) => !rank.main).map((rank) => rank.count)));
      r = additive((i) => Math.log1p(ranks[i].count) / top);
      break;
    }
    default:   // "rank", "area"
      r = additive(() => 1);
  }
  const total = r[r.length - 1];
  r = r.map((x) => x / total);
  return settings.ringSpacing === "area" ? r.map(Math.sqrt) : r;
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

// Measure each label: its main-rank box, then "rank count" on one line; one
// of MAIN_RANKS in bold, any other rank indented under the one before it.
// `width` runs from the caption's left edge, indent included.
function measureLabels(ctx, ranks) {
  return ranks.map((rank) => {
    const text = `${rank.name} ${rank.count.toLocaleString("en")}`;
    const size = LABEL_SIZE;
    const principal = MAIN_RANKS.includes(rank.name);
    const font = `${principal ? "bold " : ""}${size}px ${FONT_FAMILY}`;
    const indent = principal ? 0 : LABEL_INDENT;
    ctx.font = font;
    const width = indent + LABEL_BOX + BOX_PAD + ctx.measureText(text).width;
    return { text, font, indent, width, height: size * LINE_HEIGHT };
  });
}

// Each main rank opens a group: it and the secondary ranks after it (the
// first rank opens one, main or not).
function groupsOf(ranks) {
  const groups = [];
  ranks.forEach((rank, i) => {
    if (rank.main || i === 0) groups.push([]);
    groups[groups.length - 1].push(i);
  });
  return groups;
}

// Zoom and pan: screen = world * k + (x, y). Lines keep their on-screen width
// at any zoom, so zooming in separates them instead of thickening them.
const view = { k: 1, x: 0, y: 0 };
// Where the last drawing put each caption label, in screen px.
let captionHits = [];

function draw(canvas, ranks, radii, structure) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.setTransform(dpr * view.k, 0, 0, dpr * view.k, dpr * view.x, dpr * view.y);

  // The circle on the left, the caption in the top-right corner: one label
  // per row, in rank order from the top down (kingdom on the first row).
  const margin = 24;
  const labels = measureLabels(ctx, ranks);
  const lineH = LABEL_SIZE * LINE_HEIGHT + ROW_GAP;
  const captionW = Math.max(...labels.map((lab) => lab.width));
  // width left for the circle
  const room = settings.showRanks ? w - captionW - LABEL_GAP : w;
  const R = Math.min(h / 2 - margin, room / 2 - margin);
  const cx = room / 2, cy = h / 2;

  // rings on the same radii as the tree's arcs (below one device pixel a line
  // is drawn faded rather than thinner)
  const rankWidth = settings.rankWidth;
  if (settings.showRanks) {
    ctx.strokeStyle = RANK_COLOR;
    ctx.lineWidth = rankWidth / view.k;
    ctx.beginPath();
    for (const r of radii) {
      if (r === 0) continue;
      ctx.moveTo(cx + r * R, cy);
      ctx.arc(cx, cy, r * R, 0, 2 * Math.PI);
    }
    ctx.stroke();
  }

  if (settings.showTree) drawTree(ctx, treeLayout(structure, ranks, R), cx, cy, R, radii);

  captionHits = [];
  if (!settings.showRanks) return;

  // The caption stays put on screen, whatever the zoom. Each label opens
  // with a box, filled for a main rank and empty for a secondary one;
  // clicking the label switches it (see labelAt).
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // on a white backing, for when the tree is zoomed under it
  ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
  ctx.fillRect(w - margin - captionW - 10, margin - 8, captionW + 20, ranks.length * lineH + 12);
  const x = w - margin - captionW, rowY = (i) => margin + i * lineH;
  // a leader from where each ring crosses the horizontal radius on the right
  // (wherever the zoom puts it) up to its label's row and across to the label:
  // with the outer rings further right and their labels lower, none crosses
  ctx.strokeStyle = RANK_COLOR;
  ctx.lineWidth = rankWidth;
  ranks.forEach((rank, i) => {
    const sx = view.k * (cx + radii[i] * R) + view.x, sy = view.k * cy + view.y;
    const y = rowY(i) + labels[i].height / 2;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx, y);
    ctx.lineTo(x + labels[i].indent - LABEL_PAD, y);
    ctx.stroke();
  });
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  ctx.fillStyle = ctx.strokeStyle = BLACK;
  ctx.lineWidth = 0.75;
  labels.forEach((lab, i) => {
    const lx = x + lab.indent, y = rowY(i);
    const by = y + (lab.height - LABEL_BOX) / 2;
    if (ranks[i].main) ctx.fillRect(lx, by, LABEL_BOX, LABEL_BOX);
    else ctx.strokeRect(lx + 0.375, by + 0.375, LABEL_BOX - 0.75, LABEL_BOX - 0.75);
    ctx.font = lab.font;
    ctx.fillText(lab.text, lx + LABEL_BOX + BOX_PAD, y);
    captionHits.push({ name: ranks[i].name, x0: lx - 1, y0: y - 1, x1: x + lab.width + 1, y1: y + lab.height });
  });
}

// The control panel, a strip along the bottom of the page: one group per
// entry in CONTROLS. (Which ranks are main is set in the caption, by clicking
// their labels.)
function buildControls(panel, onChange) {
  const add = (labelText, input, output) => {
    const group = document.createElement("span");
    group.className = "control";
    const label = document.createElement("label");
    label.textContent = labelText;
    label.htmlFor = input.id;
    group.append(label, input);
    if (output) group.append(output);
    panel.append(group);
  };
  const conditional = [];   // [control, its group], greyed out when unused
  const refresh = () => {
    for (const [c, group] of conditional) {
      group.querySelector("input, select").disabled = !c.when();
      group.style.opacity = c.when() ? "" : "0.35";
    }
  };
  const changed = () => { refresh(); onChange(); };
  for (const c of CONTROLS) {
    let input, output;
    if (c.options) {
      // all the choices in view, one radio button each
      input = document.createElement("span");
      input.className = "choices";
      for (const [value, text] of c.options) {
        const choice = document.createElement("label");
        const radio = Object.assign(document.createElement("input"), { type: "radio", name: c.key, value });
        radio.checked = settings[c.key] === value;
        radio.addEventListener("change", () => { settings[c.key] = value; changed(); });
        choice.append(radio, text);
        input.append(choice);
      }
    } else if (c.min === undefined) {
      input = document.createElement("input");
      input.type = "checkbox";
      input.checked = settings[c.key];
      input.addEventListener("change", () => { settings[c.key] = input.checked; changed(); });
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
        changed();
      });
    }
    input.id = c.key;
    add(c.label, input, output);
    if (c.when) conditional.push([c, panel.lastElementChild]);
  }
  refresh();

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
buildControls(document.getElementById("controls"), update);
update();
window.addEventListener("resize", update);

// Two-finger scroll or pinch zooms around the pointer, dragging pans,
// double-click resets; clicking a caption label makes its rank main or
// secondary. Chrome and Firefox report a pinch as a wheel event with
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
let dragged = false;   // the last press panned, so it is no click
canvas.addEventListener("pointerdown", (e) => {
  dragged = false;
  if (view.k === 1) return;
  canvas.setPointerCapture(e.pointerId);
  let moved = 0;
  const move = (m) => {
    view.x += m.movementX;
    view.y += m.movementY;
    moved += Math.abs(m.movementX) + Math.abs(m.movementY);
    dragged = moved > 3;
    update();
  };
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", () => canvas.removeEventListener("pointermove", move), { once: true });
});
// the caption label under the pointer, if any (the canvas fills the window)
const labelAt = (e) =>
  captionHits.find((h) => e.clientX >= h.x0 && e.clientX <= h.x1 && e.clientY >= h.y0 && e.clientY <= h.y1);
canvas.addEventListener("click", (e) => {
  const hit = dragged ? null : labelAt(e);
  if (!hit) return;
  if (settings.mainRanks.has(hit.name)) settings.mainRanks.delete(hit.name);
  else settings.mainRanks.add(hit.name);
  update();
});
canvas.addEventListener("pointermove", (e) => (canvas.style.cursor = labelAt(e) ? "pointer" : ""));
canvas.addEventListener("dblclick", (e) => {
  if (labelAt(e)) return;
  view.k = 1;
  view.x = view.y = 0;
  update();
});
