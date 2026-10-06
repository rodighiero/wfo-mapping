// WFO radial tree — a radial dendrogram on rank rings.
// One ring per rank present in the data but the first: kingdom is the centre,
// left empty unless shown (its lines then reach in to it), and the tree
// starts at the inner ring, the rings out to the rim
// spaced in one of several ways (see ringRadii). Every taxon sits on its
// rank's ring, its line meeting the ring in the middle of the arc over its
// children; the circle is shared out by tips, so a clade's slice is
// proportional to its size, and each clade's children go largest first (see
// ladderOrder). Two lines side by side keep at least a line gap apart on
// screen where the shorter ends: clades without the room for a line of their
// own share one, in bundles that zooming in splits (see treeOpenings), and
// gaps keep the major groups apart (see treeLayout). Every parameter in `settings`
// can be changed from the control panel, and which ranks are shown by
// clicking their labels in the caption; each change redraws the page.
// The save icon beside the panel's title makes the current ones the defaults
// (web/settings.json).

const DATA = "../data/";

// The principal ranks of botanical nomenclature: the main ranks (they set the
// ring spacings), semibold and flush in the caption.
const MAIN_RANKS = ["kingdom", "phylum", "class", "order", "family", "genus", "species"];

// The kinds of rank, [label, test on the rank's name]: the principal ranks;
// the secondary ones between them; those made from another with "sub" or
// "super"; and the historical ones the Code no longer lists (any other).
const SECONDARY_RANKS = ["tribe", "section", "series", "variety", "form"];
const RANK_TYPES = [
  ["principal", (name) => MAIN_RANKS.includes(name)],
  ["secondary", (name) => SECONDARY_RANKS.includes(name)],
  ["sub/super", (name) => /^(sub|super)/.test(name)],
  ["historical", (name) => !RANK_TYPES.slice(0, -1).some(([, test]) => test(name))],
];

const settings = {
  lineWidth: 0.3,       // px, every tree line
  mainGap: 2,           // extra space before each main ring, in steps (0: none)
  ringSpacing: "rank",  // how the rings are spaced: one of RING_SPACINGS
  innerRadius: 0.2,     // the first ring round the centre, × the outer radius
  lineGap: 4,           // px, the least distance between two lines side by side, where the shorter ends
  gapShare: 0,          // share of the circle the gaps between major groups take (0: none)
  showTree: true,       // the tree layer: the dendrogram's lines and arcs
  showRanks: true,      // the ranks layer: rings, leaders and caption
  rankWidth: 0.4,       // px, every ring and leader
  ringOpacity: 0.2,     // of the rings, black (0: invisible)
  leaderOpacity: 0.2,   // of the leaders from the rings to the caption, black
  hiddenRanks: new Set(),   // ranks left out of the tree
  showRoot: false,      // the first rank's (kingdom's) lines, from the centre to the first ring
  hiddenGroups: new Set(),  // major groups left out of the tree, subtrees and all
  colorGroups: false,   // each major group's lines in its color
};

// The ways to space the rings, [value, label] (see ringRadii).
const RING_SPACINGS = [
  ["rank", "equal width"],
  ["area", "equal area"],
  ["usage", "weighted width"],
  ["usageArea", "weighted area"],
];

// A control with `types` is a row of checkboxes over the ranks present, one
// per kind of rank that has any (unticking hides them all, ticking shows them;
// half-ticked when only some are hidden). A control with `options` is a row
// of radio buttons, with `hides` a row of
// checkboxes, one per name in that list of the data (ticked: shown; its
// setting is the Set of unticked ones, never all), with `min` a slider, else
// a checkbox.
// A control with `section` starts a new titled section of the panel, which
// the controls after it join; with `below` too, the section stays under the
// one before it, in the same column (the first goes under the panel's
// title). A control without `label` has none: its section's title says what
// it is.
// Sliders with `log` move in equal ratios, not equal steps, and round to two
// significant digits: as fine at 0.1 as at 100.
const CONTROLS = [
  { section: "Tree", key: "lineGap", label: "line spacing", min: 0.5, max: 50, log: true },
  { key: "gapShare", label: "group gaps", min: 0, max: 0.5, step: 0.01 },
  { key: "lineWidth", label: "line width", min: 0.1, max: 3, step: 0.05 },
  { section: "Rings", key: "ringSpacing", label: "ring spacing", options: RING_SPACINGS },
  { key: "innerRadius", label: "inner ring", min: 0.02, max: 0.8, step: 0.01 },
  { key: "mainGap", label: "main rank space", min: 0, max: 9, step: 0.5 },
  { key: "rankWidth", label: "ring width", min: 0.1, max: 3, step: 0.05 },
  { key: "ringOpacity", label: "ring opacity", min: 0, max: 1, step: 0.05 },
  { key: "leaderOpacity", label: "leader opacity", min: 0, max: 1, step: 0.05 },
  { section: "Show", key: "showTree", label: "tree" },
  { key: "showRanks", label: "ranks" },
  { key: "colorGroups", label: "colors" },
  { section: "Rank types", below: true, key: "hiddenRanks", types: RANK_TYPES },
  { section: "Groups", key: "hiddenGroups", hides: "groups" },
];
const LOG_STEPS = 1000;     // slider positions of a log control

const BLACK = "#000";       // the tree and the caption
// The major groups' colors, when shown: nine hues 40° apart in OKLCH, all at
// lightness 0.60 and chroma 0.105, so they differ in hue alone and none
// stands out. They are handed out around the circle from the largest group,
// in this order, which keeps neighbouring sectors (12 o'clock included) apart
// for colour-blind readers (worst neighbouring ΔE 9.2) and everyone else
// (18.0), all at 3:1 or more against the page. Groups past the ninth by size
// fold into grey.
const GROUP_PALETTE = ["#5382be", "#b06e3e", "#20947d", "#8573b8", "#648e4c", "#a76799", "#947f2b", "#068fa7", "#b6646c"];
const OTHER_GREY = "#8c8b86";
const ROW_GAP = 2;          // px between label rows
const LINE_HEIGHT = 1.2;    // line spacing within a label, × font size
const FONT_FAMILY = '"IBM Plex Sans", system-ui, sans-serif';
const MONO_FAMILY = '"IBM Plex Mono", ui-monospace, monospace';   // the counts
const LABEL_SIZE = 11;      // px, every label (as the panel's text)
const LABEL_PAD = 4;        // px between a leader and its label
const LABEL_BOX = 6;        // px, side of the show/hide box that opens a label
const HIDDEN_GREY = "#999"; // the caption's hidden ranks
const LABEL_INDENT = 10;    // px, indent of a label that is not one of MAIN_RANKS
const BOX_PAD = 3;          // px between the box and the label's text
const COUNT_GAP = 8;        // px between the longest name and the counts' column
const CAPTION_MAX_H = 480;  // px, the caption's tallest

// The tree's columns. A page loaded while web_export.py replaces the two
// files, or from a stale cache, could pair a binary with another export's
// index and misread every column: refuse a binary of the wrong size, or whose
// SHA-256 does not start with the index's `version` (checked where the
// browser offers hashing: on localhost or https).
async function load() {
  const get = (file) => fetch(DATA + file, { cache: "no-store" });
  const inf = await (await get("web_inf.json")).json();
  const buf = await (await get("web_int.bin")).arrayBuffer();
  const refuse = (why) => {
    const message = `data/web_int.bin ${why}: reload the page, or export the data again`;
    document.body.prepend(Object.assign(document.createElement("p"), { textContent: message }));
    throw new Error(message);
  };
  const bytes = { int8: 1, uint8: 1, int16: 2, uint16: 2, int32: 4, uint32: 4 };
  const size = Math.max(...Object.values(inf.columns).map((c) => c.offset + inf.count * bytes[c.type]));
  if (buf.byteLength !== size) refuse(`is ${buf.byteLength} bytes, web_inf.json expects ${size}`);
  if (inf.version && crypto.subtle) {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
    const hex = [...digest].map((x) => x.toString(16).padStart(2, "0")).join("");
    if (!hex.startsWith(inf.version)) refuse(`is not the one web_inf.json describes (version ${inf.version})`);
  }
  const col = (name, Type) => new Type(buf, inf.columns[name].offset, inf.count);
  return {
    inf,
    parent: col("parent", Int32Array),
    level: col("level", Uint8Array),
    group: col("group", Uint8Array),
    n_leaves: col("n_leaves", Uint32Array),
  };
}

// Every row in the order the tree is drawn: a depth-first walk of the whole
// tree, each node's children largest first (by tips, n_leaves), equal ones
// alphabetical (in row order). Alphabetical alone would scatter small
// children between big ones, each too narrow for a line of its own and kept
// from sharing one; largest first, they come last together and share
// bundles (see treeStructure). The order is the whole
// tree's, worked out once per data, so hiding ranks or groups leaves
// everything else where it was.
const ladders = new WeakMap();   // parent column → rows in drawing order
function ladderOrder({ inf, parent, n_leaves }) {
  if (!ladders.has(parent)) {
    const n = inf.count;
    // children of i: kids[first[i]] … kids[first[i + 1] - 1]
    const first = new Uint32Array(n + 1);
    for (let i = 0; i < n; i++) if (parent[i] >= 0) first[parent[i] + 1]++;
    for (let i = 0; i < n; i++) first[i + 1] += first[i];
    const kids = new Uint32Array(first[n]), fill = first.slice(0, n);
    for (let i = 0; i < n; i++) if (parent[i] >= 0) kids[fill[parent[i]]++] = i;
    for (let i = 0; i < n; i++) {
      if (first[i + 1] - first[i] > 1) kids.subarray(first[i], first[i + 1]).sort((a, b) => n_leaves[b] - n_leaves[a] || a - b);
    }
    // from the root, row 0; the first child goes on the stack last
    const order = new Uint32Array(n), stack = [0];
    for (let k = 0; stack.length; k++) {
      const x = stack.pop();
      order[k] = x;
      for (let j = first[x + 1]; j-- > first[x];) stack.push(kids[j]);
    }
    ladders.set(parent, order);
  }
  return ladders.get(parent);
}

// Ranks present in the data, coarse → fine, with how many taxa each holds,
// whether it is a main rank (one of MAIN_RANKS), and whether it is hidden
// (the first, the root's, unless settings.showRoot: its lines from the
// centre are then left out, the root kept). The taxa are counted once per
// data.
const rankCounts = new WeakMap();   // level column → taxa per rank
function presentRanks({ inf, level }) {
  if (!rankCounts.has(level)) {
    const counts = new Uint32Array(inf.ranks.length + 1);
    for (const l of level) counts[l]++;
    rankCounts.set(level, counts);
  }
  const counts = rankCounts.get(level);
  return inf.ranks
    .map((name, l) => ({ name, level: l, count: counts[l], main: MAIN_RANKS.includes(name),
      hidden: settings.hiddenRanks.has(name) }))
    .filter((r) => r.count > 0)
    .map((r, i) => (i === 0 ? { ...r, hidden: !settings.showRoot } : r));
}

// Radius of each ring as a fraction of the outer radius: kingdom at the
// centre (0), the first ring round it at settings.innerRadius and the last on
// the rim (1), whatever the spacing. settings.ringSpacing shares out the band
// between the first ring and the rim, in steps: one per ring after the first,
// and settings.mainGap more into a main rank. The spacings answer two
// questions, how wide each step into a secondary rank is and whether the
// steps are measured in distance or in area:
//  - "rank": one wide, in distance.
//  - "area": one wide, in area, so the steps narrow going out.
//  - "usage": growing with how many taxa the rank holds, on a log scale (the
//    most used secondary rank: one), in distance, so rarely used ranks nearly
//    merge with their neighbours.
//  - "usageArea": as "usage", in area.
function ringRadii(ranks) {
  const rings = ranks.slice(1);   // the centre aside
  if (!rings.length) return [0];
  const weighted = settings.ringSpacing === "usage" || settings.ringSpacing === "usageArea";
  const inArea = settings.ringSpacing === "area" || settings.ringSpacing === "usageArea";
  const top = Math.log1p(Math.max(1, ...rings.filter((rank) => !rank.main).map((rank) => rank.count)));
  // each ring's place in the band, the first at 0
  const p = [0];
  for (let i = 1; i < rings.length; i++) {
    const step = rings[i].main ? 1 + settings.mainGap : weighted ? Math.log1p(rings[i].count) / top : 1;
    p.push(p[i - 1] + step);
  }
  // from the share of the band inside each ring (first ring 0, rim 1) to its
  // radius; a lone ring goes on the rim
  const span = p[p.length - 1];
  const inner = rings.length > 1 ? settings.innerRadius : 1;
  return [0, ...p.map((x) => {
    const t = span > 0 ? x / span : 1;
    return inArea ? Math.sqrt(inner ** 2 + t * (1 - inner ** 2)) : inner + t * (1 - inner);
  })];
}

// The tree over the shown ranks: per node its ring and the deepest ring in
// its subtree, its tips, where its line meets its ring (`line`, in tips from
// the start of its sector, its children following one another from there:
// a leaf's in its middle, any other's halfway between its first and last
// children's, in the middle of the arc over them), its children in drawing
// order (see ladderOrder), and the bundles they make, halved and halved again
// (see treeBranches). Rows are in tree order (parents first, each clade
// contiguous); row 0 is the root. A node at a rank not in `ranks` is left
// out: its children go to its nearest shown ancestor, taking its place
// among their new siblings, and the tips are
// counted again (a shown node with no shown children is one). A node in a
// group of settings.hiddenGroups is left out with its subtree (a group is a
// whole subtree); a node of no group is kept when something below it is, or
// when nothing below it belongs to a group; nothing is kept below a node left
// out, and the root is always kept.
function treeStructure({ inf, parent, level, group, n_leaves }, ranks) {
  const n = inf.count;
  const ringOf = new Int16Array(inf.ranks.length + 1).fill(-1);   // -1: hidden
  ranks.forEach((rank, i) => (ringOf[rank.level] = i));
  const groupShown = inf.groups.map((name) => !settings.hiddenGroups.has(name));
  const keep = new Uint8Array(n), grouped = new Uint8Array(n);   // grouped: it or a descendant has a group
  for (let i = n - 1; i >= 0; i--) {
    if (group[i] !== inf.no_group) [keep[i], grouped[i]] = [groupShown[group[i]] ? 1 : 0, 1];
    else if (!grouped[i]) keep[i] = 1;
    const p = parent[i];
    if (p < 0) continue;
    if (keep[i]) keep[p] = 1;
    if (grouped[i]) grouped[p] = 1;
  }
  keep[0] = 1;
  const ring = new Int16Array(n), maxRing = new Int16Array(n);
  const shown = new Int32Array(n);   // nearest shown ancestor-or-self
  const up = new Int32Array(n);      // parent among the shown nodes (-1: none)
  const first = new Uint32Array(n + 1);   // children of i: kids[first[i]] … kids[first[i + 1] - 1]
  for (let i = 0; i < n; i++) {
    if (parent[i] >= 0 && !keep[parent[i]]) keep[i] = 0;
    ring[i] = maxRing[i] = keep[i] ? ringOf[level[i]] : -1;
    if (!keep[i]) { shown[i] = up[i] = -1; continue; }   // nor anything below
    const p = parent[i] >= 0 ? shown[parent[i]] : -1;
    shown[i] = ring[i] >= 0 ? i : p;
    up[i] = ring[i] >= 0 ? p : -1;
    if (up[i] >= 0) first[up[i] + 1]++;
  }
  for (let i = 0; i < n; i++) first[i + 1] += first[i];
  const kids = new Uint32Array(first[n]), fill = first.slice(0, n);
  for (const i of ladderOrder({ inf, parent, n_leaves })) if (up[i] >= 0) kids[fill[up[i]]++] = i;
  // children come after their parent, so walking backwards completes each
  // subtree before its root
  const tips = new Uint32Array(n), line = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    if (ring[i] < 0) continue;
    if (first[i] === first[i + 1]) {
      tips[i] = 1;
      line[i] = 0.5;
    } else {
      // its first child's line, at the start, and its last's, at the end
      const fc = kids[first[i]], lc = kids[first[i + 1] - 1];
      line[i] = (line[fc] + tips[i] - tips[lc] + line[lc]) / 2;
    }
    const p = up[i];
    if (p < 0) continue;
    tips[p] += tips[i];
    if (maxRing[i] > maxRing[p]) maxRing[p] = maxRing[i];
  }
  // The bundles: each node's children halved, and the halves halved again,
  // each time where the tips on the two sides come nearest to even, down to
  // single children. A half of one child is that child; a longer one is a
  // run, numbered from n on, of kids[runFirst] … kids[runLast].
  // lo, hi: an item's (a node's or a run's) two halves, a node's those of all
  // its children (-1: none; a node with one child has it as lo).
  const at = new Float64Array(kids.length + 1);   // the tips of kids[0] … kids[k - 1]
  for (let k = 0; k < kids.length; k++) at[k + 1] = at[k] + tips[kids[k]];
  // (fewer runs than children: a node of m children has m - 2)
  const lo = new Int32Array(n + kids.length).fill(-1), hi = new Int32Array(n + kids.length).fill(-1);
  let runFirst = new Uint32Array(kids.length), runLast = new Uint32Array(kids.length), runs = 0;
  // where to halve kids[k0] … kids[k1 - 1]: the k that evens the tips best
  const half = (k0, k1) => {
    const mid = (at[k0] + at[k1]) / 2;
    let a = k0 + 1, b = k1 - 1;   // the first k from k0 + 1 with at[k] ≥ mid, at most k1 - 1
    while (a < b) {
      const m = (a + b) >> 1;
      if (at[m] < mid) a = m + 1; else b = m;
    }
    return a > k0 + 1 && mid - at[a - 1] <= at[a] - mid ? a - 1 : a;
  };
  // the item for kids[k0] … kids[k1 - 1]: the child, or a new run whose
  // halves are found later
  const pending = [];
  const item = (k0, k1) => {
    if (k1 - k0 === 1) return kids[k0];
    runFirst[runs] = k0;
    runLast[runs] = k1 - 1;
    pending.push(n + runs);
    return n + runs++;
  };
  for (let x = 0; x < n; x++) {
    const k0 = first[x], k1 = first[x + 1];
    if (k1 - k0 === 1) lo[x] = kids[k0];
    if (k1 - k0 < 2) continue;
    const k = half(k0, k1);
    lo[x] = item(k0, k);
    hi[x] = item(k, k1);
    while (pending.length) {
      const h = pending.pop(), a = runFirst[h - n], b = runLast[h - n] + 1, m = half(a, b);
      lo[h] = item(a, m);
      hi[h] = item(m, b);
    }
  }
  [runFirst, runLast] = [runFirst.slice(0, runs), runLast.slice(0, runs)];
  // a run's deepest ring, and its group (none if its children's differ); a
  // run's halves are numbered after it, so walking backwards completes them
  // first
  const runMax = new Int16Array(runs), runGroup = new Uint8Array(runs);
  const maxOf = (h) => (h < n ? maxRing[h] : runMax[h - n]);
  const groupOf = (h) => (h < n ? group[h] : runGroup[h - n]);
  for (let r = runs - 1; r >= 0; r--) {
    const a = lo[n + r], b = hi[n + r];
    runMax[r] = Math.max(maxOf(a), maxOf(b));
    runGroup[r] = groupOf(a) === groupOf(b) ? groupOf(a) : inf.no_group;
  }
  return { ring, maxRing, tips, line, first, kids, lo: lo.slice(0, n + runs), hi: hi.slice(0, n + runs),
    runFirst, runLast, runMax, runGroup, group, noGroup: inf.no_group };
}

// The tree's layout: where each clade goes, in radians clockwise from the
// top. The circle is shared out by tips but for the gaps that keep the major
// groups (flowering plants, ferns, mosses…) apart: settings.gapShare of the
// circle, shared out equally among their gaps and the one at the top
// (between the last clade and the first). A gap goes between neighbours
// under a node above the groups (of no group), unless both are of one group,
// as they can be with ranks hidden; gaps below the groups would be too many
// to show. treeBranches draws the lines and arcs from it, at any zoom.
// Returns `place`, the [start, end, line] of each node above the groups and
// of each of their children, `line` the angle of its line: halfway between
// its first and last children's, so that it meets the arc over them in the
// middle (see treeStructure's `line`); any other node follows from its
// parent's start, each as wide as its tips (see nodeSpans). And `tipAngle`,
// the angle of one tip.
function treeLayout(t) {
  const share = settings.gapShare;
  // Walk the nodes above the groups, depth first, writing the order of their
  // children and the gaps between them; angles follow once all gaps are
  // known.
  const ops = [];   // { open: node } | { close: node } | { gap: true } | { block: node }
  let gaps = 1;     // the one at the top, half each side of it
  const visit = (x) => {
    ops.push({ open: x });
    let before = null;   // the group of the child before
    for (let k = t.first[x]; k < t.first[x + 1]; k++) {
      const c = t.kids[k];
      const same = t.group[c] === before && before !== t.noGroup;
      if (before !== null && t.group[x] === t.noGroup && !same) { ops.push({ gap: true }); gaps++; }
      if (t.group[c] === t.noGroup && t.first[c] < t.first[c + 1]) visit(c);
      else ops.push({ block: c });
      before = t.group[c];
    }
    ops.push({ close: x });
  };
  visit(0);
  const tipAngle = ((1 - share) * 2 * Math.PI) / t.tips[0];
  const gapAngle = (share * 2 * Math.PI) / gaps;
  const place = new Map();
  // enclosing nodes: { node, start, lo, hi }, lo and hi its first and last
  // children's lines so far
  const open = [];
  // a child's line at angle a, for the arc of the node it is in
  const meet = (a) => {
    const x = open[open.length - 1];
    if (x) { x.lo ??= a; x.hi = a; }
  };
  let cursor = gapAngle / 2;
  for (const op of ops) {
    if (op.open !== undefined) {
      open.push({ node: op.open, start: cursor, lo: null, hi: null });
    } else if (op.close !== undefined) {
      const x = open.pop();
      const line = x.lo === null ? (x.start + cursor) / 2 : (x.lo + x.hi) / 2;
      place.set(x.node, [x.start, cursor, line]);
      meet(line);
    } else if (op.gap !== undefined) {
      cursor += gapAngle;
    } else {
      const c = op.block, start = cursor, line = start + t.line[c] * tipAngle;
      cursor += t.tips[c] * tipAngle;
      place.set(c, [start, cursor, line]);
      meet(line);
    }
  }
  return { place, tipAngle };
}

// The lines and arcs to draw at the zoom where a line needs `need` room:
// the items that show or open with that much room or more do (see
// treeOpenings). An item is a node or a run of a node's children (see
// treeStructure). An item that shows but has not opened is drawn as one line
// out to the deepest ring it reaches, in the middle of its sector: a bundle
// of all it holds. Once open, a node draws its own line out to its ring, in
// the middle of the arc over its children (see treeStructure's `line`), and
// the arc there, over its own line and its halves' that show; a run, only a
// grouping, gives way to its halves. Every item keeps its lines at any zoom,
// so zooming in only splits bundles into their halves, and no bundle is
// formed again. Only items that `seen(from ring, to ring, start, end)` says
// may show are walked into, so a deep zoom walks little more than what is on
// screen.
// lines: [angle, from ring, to ring, group]; arcs: [ring, from angle, to
// angle, group].
function treeBranches(t, spans, { shows, opens }, need, seen) {
  const n = t.ring.length, lines = [], arcs = [];
  const { line, a0, a1, runStart, runEnd } = spans;
  // the arc's extent, [first, last], over a line at angle a too
  const reach = (ext, a) => {
    if (a < ext[0]) ext[0] = a;
    if (a > ext[1]) ext[1] = a;
  };
  // the item h, which shows, its line from ring `from`, under the arc `ext`
  const visit = (h, from, ext) => {
    const node = h < n, s0 = node ? a0[h] : runStart[h - n], s1 = node ? a1[h] : runEnd[h - n];
    const to = node ? t.maxRing[h] : t.runMax[h - n], group = node ? t.group[h] : t.runGroup[h - n];
    if (opens[h] < need) {
      lines.push([(s0 + s1) / 2, from, to, group]);
      reach(ext, (s0 + s1) / 2);
    } else if (!node) {
      // off screen, the run's middle stands in for its halves' lines in the arc
      if (seen(from, to, s0, s1)) {
        for (const half of [t.lo[h], t.hi[h]]) if (half >= 0 && shows[half] >= need) visit(half, from, ext);
      } else reach(ext, (s0 + s1) / 2);
    } else {
      lines.push([line[h], from, t.ring[h], group]);
      reach(ext, line[h]);
      if (!seen(t.ring[h], to, s0, s1)) return;
      const own = [line[h], line[h]];
      for (const half of [t.lo[h], t.hi[h]]) if (half >= 0 && shows[half] >= need) visit(half, t.ring[h], own);
      if (own[1] > own[0]) arcs.push([t.ring[h], own[0], own[1], group]);
    }
  };
  // the root has no line, and its arc, at the centre, is none
  if (opens[0] >= need) {
    for (const half of [t.lo[0], t.hi[0]]) {
      if (half >= 0 && shows[half] >= need) visit(half, t.ring[0], [Infinity, -Infinity]);
    }
  }
  return { lines, arcs };
}

// The dendrogram: every line and arc of the layout in the window `win` (see
// viewWindow), one stroke per color (colorOf: a group's color, black for
// none; without it all black). In screen px, each line cut to the window's
// distances from the centre and each arc to its angles (see addArc).
function drawTree(ctx, { lines, arcs }, R, radii, colorOf, win) {
  const paths = new Map();
  const path = (group) => {
    const color = colorOf ? colorOf(group) : BLACK;
    if (!paths.has(color)) paths.set(color, new Path2D());
    return paths.get(color);
  };
  for (const [ring, from, to, group] of arcs) {
    const r = radii[ring] * R;   // (the root's, at the centre, is none)
    if (r > 0 && r >= win.rMin && r <= win.rMax) addArc(path(group), win, r, from, to);
  }
  // the root, at the centre, is left out unless shown (settings.showRoot):
  // its lines start at the first ring, leaving the middle empty
  const inner = settings.showRoot ? 0 : 1;
  for (const [a, from, to, group] of lines) {
    if (to <= inner || !win.spans(a, a)) continue;
    const r0 = Math.max(radii[Math.max(from, inner)] * R, win.rMin), r1 = Math.min(radii[to] * R, win.rMax);
    if (r0 > r1) continue;
    const p = path(group);
    p.moveTo(...win.point(r0, a));
    p.lineTo(...win.point(r1, a));
  }
  ctx.lineWidth = settings.lineWidth;
  for (const [color, p] of paths) {
    ctx.strokeStyle = color;
    ctx.stroke(p);
  }
}

// Add to `path` the arc of radius r round the centre from angle `from` to
// `to`, in screen px: only its part in the window `win` (see viewWindow), as
// chords that stay within 0.05 px of the circle. Not as a canvas arc: a
// browser may draw one as cubic curves of up to a quarter turn, off the
// circle by up to 0.03% of its radius (18 px on a ring 66,000 px in radius,
// 330 px at 200×), and deep in a zoom the centre an arc needs is millions of
// px off screen, past what single precision keeps exact.
function addArc(path, win, r, from, to) {
  const step = Math.sqrt(0.4 / (r * view.k));   // the angle of a chord 0.05 px off
  for (const [a, b] of win.clip(from, to)) {
    const n = Math.max(1, Math.ceil((b - a) / step));
    path.moveTo(...win.point(r, a));
    for (let i = 1; i <= n; i++) path.lineTo(...win.point(r, a + ((b - a) * i) / n));
  }
}

// Measure each label: its show/hide box and the rank's name, one of
// MAIN_RANKS in semibold, any other rank indented under the one before it; then
// its count, in mono, right-aligned in a column of its own: the taxa on
// screen, then all of them in brackets (see countText). The column is as
// wide as the widest count can get, every taxon on screen, so it never moves
// as the zoom changes the counts.
// `nameWidth` runs from the caption's left edge, indent included.
function measureLabels(ctx, ranks) {
  const size = LABEL_SIZE;
  const countFont = `${size}px ${MONO_FAMILY}`;
  // the baseline below the row's top: a glyph's height over the baseline
  // less its height over the top
  ctx.font = `${size}px ${FONT_FAMILY}`;
  ctx.textBaseline = "alphabetic";
  const overBaseline = ctx.measureText("H").actualBoundingBoxAscent;
  ctx.textBaseline = "top";
  const baseline = overBaseline - ctx.measureText("H").actualBoundingBoxAscent;
  return ranks.map((rank) => {
    const principal = MAIN_RANKS.includes(rank.name);
    const font = `${principal ? "600 " : ""}${size}px ${FONT_FAMILY}`;
    const indent = principal ? 0 : LABEL_INDENT;
    ctx.font = font;
    const nameWidth = indent + LABEL_BOX + BOX_PAD + ctx.measureText(rank.name).width;
    ctx.font = countFont;
    const countWidth = ctx.measureText(countText(rank.count, rank.count)).width;
    return { name: rank.name, font, countFont, indent, nameWidth, countWidth, baseline,
      height: size * LINE_HEIGHT };
  });
}

// A label's count: the taxa on screen (null: none can be, for a hidden rank)
// and, in brackets, all the rank holds.
const countText = (seen, total) =>
  `${seen === null ? "–" : seen.toLocaleString("en")} (${total.toLocaleString("en")})`;

// The angles, [start, end], of every node of the tree, and of its line
// (`line`), whether or not it is drawn: by the layout where it places them,
// else following one another from their parent's start, each as wide as its
// tips. The same for each run of a node's children (`runStart`, `runEnd`),
// from its first child's start to its last's end. And, to count a clade's
// taxa without walking it:
// the nodes numbered depth first (`pre`), so that a clade is numbers pre[x]
// … end[x] - 1, and per ring the numbers of its nodes, in order (`atRing`).
function nodeSpans(t, { place, tipAngle }) {
  const n = t.ring.length, a0 = new Float64Array(n), a1 = new Float64Array(n), line = new Float64Array(n);
  const pre = new Uint32Array(n), end = new Uint32Array(n), order = [];
  const atRing = Array.from({ length: t.maxRing[0] + 1 }, () => []);
  [a0[0], a1[0], line[0]] = place.get(0);
  for (const stack = [0]; stack.length;) {
    const x = stack.pop();
    pre[x] = order.length;
    order.push(x);
    atRing[t.ring[x]].push(pre[x]);
    let cursor = a0[x];
    for (let k = t.first[x]; k < t.first[x + 1]; k++) {
      const c = t.kids[k], p = place.get(c);
      a0[c] = p ? p[0] : cursor;
      line[c] = p ? p[2] : a0[c] + t.line[c] * tipAngle;
      a1[c] = cursor = p ? p[1] : cursor + t.tips[c] * tipAngle;
      stack.push(c);
    }
  }
  // a clade ends where the next node not in it starts: after its last child's
  for (let j = order.length - 1; j >= 0; j--) {
    const x = order[j];
    end[x] = j + 1;
    for (let k = t.first[x]; k < t.first[x + 1]; k++) end[x] = Math.max(end[x], end[t.kids[k]]);
  }
  const runs = t.runFirst.length;
  const runStart = new Float64Array(runs), runEnd = new Float64Array(runs);
  for (let r = 0; r < runs; r++) [runStart[r], runEnd[r]] = [a0[t.kids[t.runFirst[r]]], a1[t.kids[t.runLast[r]]]];
  return { a0, a1, line, runStart, runEnd, pre, end,
    atRing: atRing.map((list) => Uint32Array.from(list)) };
}

// When each item shows and when it opens (see treeBranches): the most room
// on screen a line may need for it to, in units of the outer radius (0:
// never; a single taxon never opens). An item shows once its line, in the
// middle of its sector, keeps a line gap from every line drawn beside it,
// measured at the outer end of the stretch the two share (lines close in
// toward the centre as radial lines do). It opens once one of its halves
// shows and, for a node, its own line, which then stops at its ring, keeps
// that gap too; a half that has not the room yet waits for it, a gap of a
// few line gaps at most, its line being in the middle of it. Lines nearer
// the centre come first: while one waits, its place is kept from lines that
// start further out, so that a clade is not crowded out by the detail of
// its neighbour's. Worked out from the whole view in, one item at a time in
// the order they find the room, each against the lines drawn (or waiting)
// by then, so that what shows or opens stays so and nothing shows before
// the item it is in opens. Returns `shows`
// and `opens`, per item, and `least`, where the last item shows or opens.
function treeOpenings(t, { a0, a1, line, runStart, runEnd }, radii) {
  const n = t.ring.length, items = t.lo.length, TURN = 2 * Math.PI, { lo, hi } = t;
  // per item: its sector, its line as a bundle (in the middle of the
  // sector) and, for a node, once open (see treeStructure's `line`), the
  // ring its lines start from (its node's) and the deepest it reaches, and
  // the item it is a half of
  const s0 = new Float64Array(items), s1 = new Float64Array(items), mid = new Float64Array(items);
  const from = new Int16Array(items), deep = new Int16Array(items), up = new Int32Array(items).fill(-1);
  for (let h = 0; h < items; h++) {
    const node = h < n;
    [s0[h], s1[h]] = node ? [a0[h], a1[h]] : [runStart[h - n], runEnd[h - n]];
    mid[h] = (s0[h] + s1[h]) / 2;
    deep[h] = node ? t.maxRing[h] : t.runMax[h - n];
  }
  for (const stack = [0]; stack.length;) {
    const h = stack.pop(), f = h < n ? t.ring[h] : from[h];
    for (const c of [lo[h], hi[h]]) {
      if (c < 0) continue;
      [from[c], up[c]] = [f, h];
      stack.push(c);
    }
  }
  const shows = new Float64Array(items), opens = new Float64Array(items);
  shows[0] = Infinity;   // the root, which has no line

  // The nearest a line at angle `qa`, from ring `qf` out to ring `qe`, comes
  // to the lines drawn outside item `out`, or waiting there from further in,
  // by the room between them (their angle apart times the radius where the
  // shorter ends, past ring qf):
  // walking out from `out`, both ways round, through the items beside it,
  // nearest first, and only as far as could come nearer.
  let qa = 0, qf = 0, qe = 0, best = Infinity, shift = 0, skip = -1;
  const meet = (a, end) => {
    const q = Math.abs(qa - a) * radii[Math.min(qe, end)];
    if (q < best) best = q;
  };
  // the lines in item x, all on one side of qa (dir -1: before it), shifted
  // by `shift` round the circle; none nearer than its edge, at the least
  // radius one of them beside the line could be measured at
  const look = (x, dir) => {
    if (x === skip) return;
    if (!(shows[x] > 0)) {
      // waiting for room: its place is kept from lines that start further out
      if (x !== 0 && opens[up[x]] > 0 && from[x] < qf && deep[x] > qf) meet(mid[x] + shift, deep[x]);
      return;
    }
    if (from[x] >= qe || deep[x] <= qf) return;   // none beside it
    const r = radii[Math.min(qe, Math.max(qf, from[x]) + 1)];
    if (Math.abs(qa - (dir < 0 ? s1[x] : s0[x]) - shift) * r >= best) return;
    if (!(opens[x] > 0)) {   // one line, a bundle (none for the root)
      if (x !== 0) meet(mid[x] + shift, deep[x]);
      return;
    }
    if (x < n && t.ring[x] > qf) meet(line[x] + shift, t.ring[x]);   // a node's own line
    const near = dir < 0 ? hi[x] : lo[x], far = dir < 0 ? lo[x] : hi[x];
    if (near >= 0) look(near, dir);
    if (far >= 0) look(far, dir);
  };
  const nearest = (out, a, f, e) => {
    qa = a;
    qf = f;
    qe = e;
    best = Infinity;
    for (let dir = -1; dir <= 1; dir += 2) {
      shift = 0;
      let x = out;
      while (x !== 0) {
        const p = up[x], beside = dir < 0 ? (x === hi[p] ? lo[p] : -1) : (x === lo[p] ? hi[p] : -1);
        if (beside >= 0) look(beside, dir);
        if (Math.abs(qa - (dir < 0 ? s0[p] : s1[p])) * radii[qf + 1] >= best) break;
        x = p;
      }
      // round past the top, from the circle's far end
      if (x !== 0) continue;
      shift = dir < 0 ? -TURN : TURN;
      skip = out;
      look(0, dir);
      skip = -1;
    }
    return best;
  };
  // the room an item's line needs to show, with what is drawn now (lines
  // outside it, its other half included if it shows)
  const showRoom = (c) => nearest(c, mid[c], from[c], deep[c]);
  // the room item h needs to open: its own line, out to its ring, and the
  // halves' (whichever has more room; each half's is kept in `halfRoom`)
  const halfRoom = [0, 0];
  const openRoom = (h) => {
    const own = h === 0 || h >= n ? Infinity : nearest(h, line[h], from[h], t.ring[h]);
    halfRoom[0] = lo[h] >= 0 ? showRoom(lo[h]) : -Infinity;
    halfRoom[1] = hi[h] >= 0 ? showRoom(hi[h]) : -Infinity;
    return Math.min(own, Math.max(halfRoom[0], halfRoom[1]));
  };

  // what may show or open next, the most room first (a binary heap of
  // items, an item to show stored as ~item)
  const keys = [], ids = [];
  const push = (h, k) => {
    let i = keys.length;
    keys.push(k);
    ids.push(h);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] >= k) break;
      [keys[i], ids[i]] = [keys[p], ids[p]];
      i = p;
    }
    [keys[i], ids[i]] = [k, h];
  };
  const pop = () => {
    const top = [keys[0], ids[0]], k = keys.pop(), h = ids.pop();
    if (!keys.length) return top;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= keys.length) break;
      if (c + 1 < keys.length && keys[c + 1] > keys[c]) c++;
      if (keys[c] <= k) break;
      [keys[i], ids[i]] = [keys[c], ids[c]];
      i = c;
    }
    [keys[i], ids[i]] = [k, h];
    return top;
  };
  // a shown item that can open: at most when the item it is in did, which
  // its turn will tell
  const canOpen = (h, k) => {
    if (lo[h] >= 0) push(h, k);
  };
  canOpen(0, Infinity);
  let least = Infinity;
  while (keys.length) {
    const [k, id] = pop();
    const h = id < 0 ? ~id : id;
    // lines drawn since may have come nearer: then it waits its turn again
    const q = id < 0 ? showRoom(h) : openRoom(h);
    if (q < k * (1 - 1e-12)) {
      push(id, q);
      continue;
    }
    least = k;
    if (id < 0) {
      shows[h] = k;
      canOpen(h, k);
      continue;
    }
    opens[h] = k;
    // its halves (their room from openRoom, just now): the roomier shows,
    // and the other too if it has the room beside it, else it waits for it
    const [a, b] = halfRoom[0] >= halfRoom[1] ? [lo[h], hi[h]] : [hi[h], lo[h]];
    shows[a] = k;
    if (b >= 0) {
      const r = Math.min(halfRoom[a === lo[h] ? 1 : 0], Math.abs(mid[a] - mid[b]) * radii[Math.min(deep[a], deep[b])]);
      if (r >= k * (1 - 1e-12)) shows[b] = k;
      else push(~b, r);
    }
    canOpen(a, k);
    if (b >= 0 && shows[b] > 0) canOpen(b, k);
  }
  return { shows, opens, least };
}

// How many of the sorted `list` are below v.
function below(list, v) {
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] < v) lo = mid + 1; else hi = mid;
  }
  return lo;
}

// The taxa on screen, per ring: those whose place on their ring, where their
// line meets it, falls in the w × h window (see viewWindow) and
// under none of `covers`, the boxes [x0, y0, x1, y1] the caption and the
// panel hide. A clade's taxa lie in its sector, its angles from its ring out
// to its deepest: a clade whose sector's bounding box misses the window, or
// lies under a cover, is skipped; one whose box is in the window clear of
// every cover is counted without walking it; with the whole circle so,
// every taxon of the tree is.
function onScreen(t, layout, R, radii, win, w, h, covers) {
  const counts = new Uint32Array(radii.length);
  // where a box [x0, y0, x1, y1] is: 1 in sight, -1 out of it, 0 both
  const sight = (x0, y0, x1, y1) => {
    if (x1 < 0 || x0 > w || y1 < 0 || y0 > h) return -1;
    let clear = x0 >= 0 && x1 <= w && y0 >= 0 && y1 <= h;
    for (const [cx0, cy0, cx1, cy1] of covers) {
      if (x0 >= cx0 && x1 <= cx1 && y0 >= cy0 && y1 <= cy1) return -1;
      if (x1 >= cx0 && x0 <= cx1 && y1 >= cy0 && y0 <= cy1) clear = false;
    }
    return clear ? 1 : 0;
  };
  const [X, Y] = win.point(0, 0), kR = view.k * R;
  if (sight(X - kR, Y - kR, X + kR, Y + kR) > 0) {
    for (let i = 0; i < t.ring.length; i++) if (t.ring[i] >= 0) counts[t.ring[i]]++;
    return counts;
  }
  const { a0, a1, line, pre, end, atRing } = layout.spans;
  // the sector's box, from its corners and the outer arc's points furthest
  // up, right, down and left: where it is (see sight)
  const QUARTER = Math.PI / 2;
  const boxIn = (x) => {
    const r0 = radii[t.ring[x]] * R, r1 = radii[t.maxRing[x]] * R;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const add = ([px, py]) => {
      x0 = Math.min(x0, px); x1 = Math.max(x1, px);
      y0 = Math.min(y0, py); y1 = Math.max(y1, py);
    };
    add(win.point(r0, a0[x])); add(win.point(r0, a1[x]));
    add(win.point(r1, a0[x])); add(win.point(r1, a1[x]));
    for (let a = Math.ceil(a0[x] / QUARTER) * QUARTER; a < a1[x]; a += QUARTER) add(win.point(r1, a));
    return sight(x0, y0, x1, y1);
  };
  for (const stack = [0]; stack.length;) {
    const x = stack.pop(), r = radii[t.ring[x]] * R;
    // past the window, and so is everything below
    if (r > win.rMax || radii[t.maxRing[x]] * R < win.rMin || !win.spans(a0[x], a1[x])) continue;
    const box = t.first[x] < t.first[x + 1] ? boxIn(x) : 0;
    if (box < 0) continue;
    if (box > 0) {
      for (let ring = t.ring[x]; ring <= t.maxRing[x]; ring++) {
        counts[ring] += below(atRing[ring], end[x]) - below(atRing[ring], pre[x]);
      }
      continue;
    }
    const [px, py] = win.point(r, line[x]);
    if (sight(px, py, px, py) > 0) counts[t.ring[x]]++;
    for (let k = t.first[x]; k < t.first[x + 1]; k++) stack.push(t.kids[k]);
  }
  return counts;
}

// The tree's layout and its spans, kept while nothing they depend on changes
// (the tree, the gaps), and when its items open, kept while the rings stay
// put too, so zooming and panning only walk them again (see treeBranches).
// Working out the openings takes a few hundred ms: while the gaps or the
// rings keep changing (a slider dragged), the last ones stand in, and they
// are worked out again once the sliders have stayed put for a moment.
let layoutKept = {};
function layoutOf(structure, radii) {
  const kept = layoutKept;
  if (kept.structure !== structure || kept.gapShare !== settings.gapShare) {
    const layout = treeLayout(structure);
    layout.spans = nodeSpans(structure, layout);
    if (kept.structure === structure) layout.openings = kept.layout.openings;
    layoutKept = { structure, gapShare: settings.gapShare, layout, changed: kept.changed };
  }
  const { layout } = layoutKept, key = [settings.gapShare, ...radii].join();
  if (layoutKept.key !== key) {
    if (layout.openings && performance.now() - layoutKept.changed < 300) {
      clearTimeout(layoutKept.timer);
      layoutKept.timer = setTimeout(update, 300);
    } else {
      layout.openings = treeOpenings(structure, layout.spans, radii);
      layoutKept.key = key;
    }
    layoutKept.changed = performance.now();
  }
  return layout;
}

// Zoom and pan: screen = world * k + (x, y). Lines keep their on-screen width
// at any zoom, so zooming in separates them instead of thickening them, and
// so does the line gap, so zooming in splits bundles into finer branches.
const view = { k: 1, x: 0, y: 0 };
let deepest = 0;   // twice the zoom where every taxon has a line of its own (see maxZoom)

// The part of the plane in the window, around the circle's centre (cx, cy),
// in world px: from rMin to rMax away from the centre and, when the centre
// is off screen, at angles from aMin over aSpan (radians clockwise from the
// top; the whole turn otherwise). `spans(start, end)`: whether the angles
// from start to end meet the window's; `clip(start, end)`: the parts that
// do. `point(r, a)`: where r from the centre at angle a is on screen, in
// screen px. The tree is drawn from these points, worked out in double
// precision and all near the screen, so it stays exact at any zoom: world px
// scaled by the canvas would lose precision deep in a zoom in browsers that
// draw in single precision.
function viewWindow(w, h, cx, cy) {
  const m = 2;   // px of margin, for the lines' width
  const x0 = (-m - view.x) / view.k - cx, x1 = (w + m - view.x) / view.k - cx;
  const y0 = (-m - view.y) / view.k - cy, y1 = (h + m - view.y) / view.k - cy;
  const rMin = Math.hypot(Math.max(x0, 0, -x1), Math.max(y0, 0, -y1));
  const rMax = Math.hypot(Math.max(-x0, x1), Math.max(-y0, y1));
  const TURN = 2 * Math.PI;
  let aMin = 0, aSpan = TURN;
  if (rMin > 0) {
    // the corners seen from the centre, all within half a turn of the middle
    const angle = (x, y) => Math.atan2(x, -y);
    const mid = angle((x0 + x1) / 2, (y0 + y1) / 2);
    const off = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => {
      const d = angle(x, y) - mid;
      return d - TURN * Math.round(d / TURN);
    });
    aMin = mid + Math.min(...off);
    aSpan = Math.max(...off) - Math.min(...off);
  }
  const fromMin = (a) => (((a - aMin) % TURN) + TURN) % TURN;
  const spans = (start, end) => {
    const s = fromMin(start);
    return s <= aSpan || s + (end - start) >= TURN;
  };
  const clip = (start, end) => {
    if (aSpan >= TURN) return [[start, end]];
    const s = fromMin(start), e = s + (end - start), parts = [];
    if (s <= aSpan) parts.push([aMin + s, aMin + Math.min(e, aSpan)]);
    if (e >= TURN) parts.push([aMin, aMin + Math.min(e - TURN, aSpan)]);   // coming round again
    return parts;
  };
  const X = view.k * cx + view.x, Y = view.k * cy + view.y;   // the centre on screen
  const point = (r, a) => [X + view.k * r * Math.sin(a), Y - view.k * r * Math.cos(a)];
  return { rMin, rMax, spans, clip, point };
}
// Where the last drawing put each caption label, in screen px.
let captionHits = [];

// allRanks: every rank present, for the caption; ranks: the shown ones, for
// the rings and the tree (radii: theirs). The canvas fills the window, the
// panel floating over it in `panelBox` (its bounding rectangle).
function draw(canvas, allRanks, ranks, radii, structure, panelBox) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext("2d");
  // everything in screen px (see viewWindow)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  // The circle fills the window, in its middle, behind the caption on the
  // right and the panel on the left: the caption has one label per row, in
  // rank order from the top down (kingdom on the first row).
  const margin = 24;
  const labels = measureLabels(ctx, allRanks);
  const lineH = LABEL_SIZE * LINE_HEIGHT + ROW_GAP;
  const captionW = Math.max(...labels.map((lab) => lab.nameWidth)) + COUNT_GAP +
    Math.max(...labels.map((lab) => lab.countWidth));
  // (at least a pixel: a window too small for the circle must not make it
  // negative, which the canvas refuses to draw)
  const R = Math.max(1, Math.min(w, h) / 2 - margin);
  const cx = w / 2, cy = h / 2;
  const win = viewWindow(w, h, cx, cy);

  // rings on the same radii as the tree's arcs (below one device pixel a line
  // is drawn faded rather than thinner)
  if (settings.showRanks) {
    const rings = new Path2D();
    for (const r of radii) {
      if (r > 0 && r * R >= win.rMin && r * R <= win.rMax) addArc(rings, win, r * R, 0, 2 * Math.PI);
    }
    ctx.strokeStyle = `rgba(0, 0, 0, ${settings.ringOpacity})`;
    ctx.lineWidth = settings.rankWidth;
    ctx.stroke(rings);
  }

  // The caption's place on screen, and its white backing, for when the tree
  // is zoomed under it.
  // the rows spread evenly down the circle's height, from its top to its
  // bottom, or to above the panel when that comes first and reaches under
  // the caption; at most CAPTION_MAX_H tall, centred on the circle's centre
  // as far as that span allows (rows never closer than lineH)
  const rowH = labels[0].height, n = allRanks.length;
  const x = w - margin - captionW;
  const captionEnd = panelBox.right > x - 10 ? Math.min(cy + R, panelBox.top - margin) : cy + R;
  const spanH = Math.min(captionEnd - (cy - R), CAPTION_MAX_H);
  const step = n > 1 ? Math.max(lineH, (spanH - rowH) / (n - 1)) : 0;
  const top = Math.max(cy - R, Math.min(cy - spanH / 2, captionEnd - spanH));
  const rowY = (i) => top + i * step;
  const captionH = rowY(n - 1) + rowH - rowY(0);
  const backing = [x - 10, rowY(0) - 8, captionW + 20, captionH + 16];
  // a leader from where each ring crosses the horizontal radius on the right
  // (wherever the zoom puts it) up to its label's row and across to the label:
  // with the outer rings further right and their labels lower, none crosses.
  // In screen px, like the caption.
  const ringOf = new Map(ranks.map((rank, j) => [rank.level, j]));
  const drawLeaders = () => {
    ctx.strokeStyle = `rgba(0, 0, 0, ${settings.leaderOpacity})`;
    ctx.lineWidth = settings.rankWidth;
    allRanks.forEach((rank, i) => {
      // no ring to lead from: a hidden rank (the root's leads from the centre)
      if (rank.hidden) return;
      const sx = view.k * (cx + radii[ringOf.get(rank.level)] * R) + view.x, sy = view.k * cy + view.y;
      const y = rowY(i) + labels[i].height / 2;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx, y);
      ctx.lineTo(x + labels[i].indent - LABEL_PAD, y);
      ctx.stroke();
    });
  };

  // the leaders behind the tree, like the rings
  if (settings.showRanks) drawLeaders();
  const colorOf = settings.colorGroups ? (group) => groupColors[group] ?? BLACK : null;
  const layout = layoutOf(structure, radii);
  // twice the zoom where every taxon has a line of its own (see maxZoom)
  deepest = layout.openings.least > 0 ? (2 * settings.lineGap) / (R * layout.openings.least) : 0;
  if (settings.showTree) {
    // the branches at this zoom, walked only where some of them may show: a
    // line needs a line gap of room on screen
    const seen = (from, to, start, end) => radii[from] * R <= win.rMax && radii[to] * R >= win.rMin &&
      win.spans(start, end);
    const branches = treeBranches(structure, layout.spans, layout.openings, settings.lineGap / (R * view.k), seen);
    drawTree(ctx, branches, R, radii, colorOf, win);
  }

  // the taxa on screen, out from under the panel and the caption (when
  // shown), per rank shown (ringOf: its ring)
  const covers = [[panelBox.left, panelBox.top, panelBox.right, panelBox.bottom]];
  if (settings.showRanks) covers.push([backing[0], backing[1], backing[0] + backing[2], backing[1] + backing[3]]);
  const shownCounts = onScreen(structure, layout, R, radii, win, w, h, covers);

  // The lines of context, centred over and under the circle (in the window),
  // the figures they share in the same order: over it, the view (the taxa
  // on screen, as the caption counts them, all accepted, the tree drawing no
  // synonyms nor unchecked names; the ranks and groups shown; the zoom),
  // under it, WFO (the release and its DOI; its names by status, which add
  // up to all it lists; its ranks and groups).
  const num = (v) => v.toLocaleString("en");
  const groupsShown = data.inf.groups.filter((name) => !settings.hiddenGroups.has(name)).length;
  viewInfo.textContent = [
    `${num(shownCounts.reduce((sum, c) => sum + c, 0))} taxa`,
    "0 synonyms", "0 unchecked",
    `${allRanks.filter((rank) => !rank.hidden).length} of ${allRanks.length} ranks`,
    `${groupsShown} of ${data.inf.groups.length} groups`,
    `zoom ${view.k < 10 ? view.k.toFixed(1) : Math.round(view.k)}×`,
  ].join(" · ");
  viewInfo.style.top = `${Math.max(cy - R - 8 - viewInfo.offsetHeight, 8)}px`;
  const [release, doi] = data.inf.source.split(/,\s*/);
  wfoInfo.textContent = [
    release, doi,
    `${num(data.inf.names.accepted)} accepted taxa`,
    `${num(data.inf.names.synonym)} synonyms`,
    `${num(data.inf.names.unchecked)} unchecked`,
    `${allRanks.length} ranks`,
    `${data.inf.groups.length} groups`,
  ].join(" · ");
  wfoInfo.style.top = `${Math.min(cy + R + 8, h - 8 - wfoInfo.offsetHeight)}px`;

  captionHits = [];
  if (!settings.showRanks) return;

  // The caption stays put on screen, whatever the zoom. Each label opens
  // with an empty box, black for a shown rank and grey for a hidden one (its
  // text grey too); clicking the label shows or hides the rank (see labelAt). The
  // first, the root's, shows or hides its lines from the centre.
  ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
  ctx.fillRect(...backing);
  // the leaders' ends again, on the backing
  ctx.save();
  ctx.beginPath();
  ctx.rect(...backing);
  ctx.clip();
  drawLeaders();
  ctx.restore();
  // names and counts on one baseline, whatever their fonts
  ctx.textBaseline = "alphabetic";
  ctx.lineWidth = 0.75;
  labels.forEach((lab, i) => {
    const rank = allRanks[i], lx = x + lab.indent, y = rowY(i);
    const by = y + lab.baseline - LABEL_BOX;   // sitting on the baseline
    ctx.fillStyle = ctx.strokeStyle = rank.hidden ? HIDDEN_GREY : BLACK;
    ctx.strokeRect(lx + 0.375, by + 0.375, LABEL_BOX - 0.75, LABEL_BOX - 0.75);
    ctx.font = lab.font;
    ctx.textAlign = "left";
    ctx.fillText(lab.name, lx + LABEL_BOX + BOX_PAD, y + lab.baseline);
    ctx.font = lab.countFont;
    ctx.textAlign = "right";
    const ring = ringOf.get(rank.level);
    ctx.fillText(countText(ring === undefined ? null : shownCounts[ring], rank.count), x + captionW, y + lab.baseline);
    captionHits.push({ name: rank.name, root: i === 0, x0: lx - 1, y0: y - 1, x1: x + captionW + 1, y1: y + lab.height });
  });
}

// The control panel, floating over the top left of the page: its title,
// with an icon beside it that saves the settings, then one row per entry in
// CONTROLS, in titled sections one under another.
// (Which ranks are shown is also set in the caption, by clicking their
// labels.)
// lists: the names a `hides` control draws on, e.g. { groups: [...] }
function buildControls(panel, onChange, lists) {
  // the title and the save icon (a floppy disk); what a save did shows beside
  // them for a moment
  const save = Object.assign(document.createElement("button"), { type: "button", title: "save settings as the defaults" });
  save.setAttribute("aria-label", "save settings");
  save.innerHTML = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" ' +
    'stroke="currentColor" stroke-linejoin="round"><path d="M1.5 1.5h10l3 3v10h-13z M4.5 1.5v4h6v-4 M3.5 14.5v-5h9v5"/></svg>';
  const saved = document.createElement("span");
  save.addEventListener("click", async () => {
    saved.textContent = (await saveSettings()) ? "saved as default" : "downloaded";
    setTimeout(() => (saved.textContent = ""), 1500);
  });
  const header = document.createElement("header");
  header.append(Object.assign(document.createElement("h1"), { textContent: "Settings" }), save, saved);
  panel.append(header);

  let section;   // where the next row goes
  // kind: "check" (the box before its label), "slider" or "list" (the label
  // above its choices)
  const add = (kind, labelText, input, output) => {
    const group = document.createElement("div");
    group.className = `control ${kind}`;
    const label = document.createElement("label");
    label.textContent = labelText;
    label.htmlFor = input.id;
    if (kind === "check") group.append(input, label);
    else if (labelText) group.append(label, input);
    else group.append(input);
    if (output) group.append(output);
    section.append(group);
  };
  const syncs = [];         // checkboxes that follow settings changed elsewhere
  const refresh = () => { for (const sync of syncs) sync(); };
  const changed = () => { refresh(); onChange(); };
  for (const c of CONTROLS) {
    if (c.section) {
      section = document.createElement("section");
      section.append(Object.assign(document.createElement("h2"), { textContent: c.section }));
      if (c.below || panel.lastElementChild === header) {
        // the section (or title) before and this one, stacked in one column
        let stack = panel.lastElementChild;
        if (!stack.classList.contains("stack")) {
          const before = stack;
          stack = Object.assign(document.createElement("div"), { className: "stack" });
          before.replaceWith(stack);
          stack.append(before);
        }
        stack.append(section);
      } else panel.append(section);
    }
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
    } else if (c.types) {
      // the first rank, the root's, is never hidden, so it is left out
      input = document.createElement("span");
      input.className = "choices";
      for (const [text, test] of c.types) {
        const members = lists.ranks.slice(1).filter(test);
        if (!members.length) continue;
        const choice = document.createElement("label");
        const box = Object.assign(document.createElement("input"), { type: "checkbox" });
        box.addEventListener("change", () => {
          for (const name of members) {
            if (box.checked) settings[c.key].delete(name);
            else settings[c.key].add(name);
          }
          changed();
        });
        syncs.push(() => {
          const hidden = members.filter((name) => settings[c.key].has(name)).length;
          box.checked = hidden === 0;
          box.indeterminate = hidden > 0 && hidden < members.length;
        });
        choice.append(box, text);
        input.append(choice);
      }
    } else if (c.hides) {
      // one checkbox per name, all in view; the last one ticked stays ticked
      input = document.createElement("span");
      input.className = "choices";
      for (const name of lists[c.hides]) {
        const choice = document.createElement("label");
        const box = Object.assign(document.createElement("input"), { type: "checkbox" });
        box.checked = !settings[c.key].has(name);
        box.addEventListener("change", () => {
          const others = lists[c.hides].filter((other) => other !== name);
          if (!box.checked && others.every((other) => settings[c.key].has(other))) { box.checked = true; return; }
          if (box.checked) settings[c.key].delete(name);
          else settings[c.key].add(name);
          changed();
        });
        choice.append(box, name);
        if (lists.colors?.[c.hides]) {
          // the name in the group's color while the groups are colored (grey
          // when unticked, as any)
          const color = lists.colors[c.hides][lists[c.hides].indexOf(name)];
          syncs.push(() => (choice.style.color = settings.colorGroups && box.checked ? color : ""));
        }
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
    add(c.options || c.types || c.hides ? "list" : c.min === undefined ? "check" : "slider", c.label, input, output);
  }
  refresh();

  return refresh;
}

// Defaults saved from the panel, if any: web/settings.json overrides the
// values in `settings`; keys it lacks keep theirs, keys `settings` lacks are
// ignored, and so is a value of the wrong kind (a slider's is kept in its
// range, a choice's must be one of its options).
async function loadSettings() {
  let saved;
  try {
    const response = await fetch("settings.json");
    if (!response.ok) return;
    saved = await response.json();
  } catch {
    return;
  }
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return;
  for (let [key, value] of Object.entries(saved)) {
    if (!(key in settings)) continue;
    const current = settings[key], control = CONTROLS.find((c) => c.key === key);
    if (current instanceof Set) {
      if (Array.isArray(value)) settings[key] = new Set(value.filter((v) => typeof v === "string"));
      continue;
    }
    if (typeof value !== typeof current || (typeof value === "number" && !Number.isFinite(value))) continue;
    if (control?.options && !control.options.some(([option]) => option === value)) continue;
    if (control?.min !== undefined) value = Math.min(control.max, Math.max(control.min, value));
    settings[key] = value;
  }
}

// Save the current settings as the page's defaults, through serve.py. Without
// it (a plain static server), download them as JSON instead, named with the
// time they were saved. Returns whether they became the defaults.
async function saveSettings() {
  // the Sets as arrays
  const json = JSON.stringify(settings, (key, value) => (value instanceof Set ? [...value] : value), 2);
  try {
    const response = await fetch("/settings", { method: "POST", body: json, headers: { "Content-Type": "application/json" } });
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
// Saved settings may name ranks or groups this data lacks, or hide every
// group: keep only the names it has, and at least one group shown.
settings.hiddenRanks = new Set([...settings.hiddenRanks].filter((name) => data.inf.ranks.includes(name)));
settings.hiddenGroups = new Set([...settings.hiddenGroups].filter((name) => data.inf.groups.includes(name)));
if (settings.hiddenGroups.size === data.inf.groups.length) settings.hiddenGroups.clear();
// Each major group's color (see GROUP_PALETTE): the groups in the order they
// come round the circle (see ladderOrder), starting from the largest; past
// the ninth largest (as many as GROUP_PALETTE has colors), grey. Indexed by
// group, as in the data.
function assignGroupColors(data) {
  const { inf, group } = data;
  const size = new Array(inf.groups.length).fill(0), order = [];
  for (const i of ladderOrder(data)) {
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
const groupColors = assignGroupColors(data);

// the tree over the shown ranks and groups, built again only when they change
let structure, structureOf;
let pending = false;
const update = () => {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    const allRanks = presentRanks(data), ranks = allRanks.filter((rank, i) => i === 0 || !rank.hidden);
    const key = ranks.map((rank) => rank.level).join() + "|" + [...settings.hiddenGroups].sort().join();
    if (key !== structureOf) [structure, structureOf] = [treeStructure(data, ranks), key];
    draw(canvas, allRanks, ranks, ringRadii(ranks), structure, panel.getBoundingClientRect());
  });
};
const panel = document.getElementById("controls");
const viewInfo = document.getElementById("view-info"), wfoInfo = document.getElementById("wfo-info");
const refreshControls = buildControls(panel, update,
  { groups: data.inf.groups, ranks: presentRanks(data).map((rank) => rank.name), colors: { groups: groupColors } });
update();
window.addEventListener("resize", update);
// the panel can grow or shrink: keep the caption clear of it
new ResizeObserver(update).observe(panel);
// the canvas draws in the fallback font until its own faces have loaded,
// which nothing else asks for: ask, then draw (and measure) again
Promise.all([`${LABEL_SIZE}px ${FONT_FAMILY}`, `600 ${LABEL_SIZE}px ${FONT_FAMILY}`,
  `${LABEL_SIZE}px ${MONO_FAMILY}`].map((font) => document.fonts.load(font)))
  .then(update, () => {});

// Two-finger scroll or pinch zooms around the pointer, dragging pans,
// double-click resets; clicking a caption label shows or hides its rank. Chrome and Firefox report a pinch as a wheel event with
// ctrlKey set; Safari sends its own gesture events, so while one is under way
// its wheel events are ignored to keep from zooming twice.
// The deepest zoom: twice the one where the last taxon gets a line of its
// own, so that every taxon has one with room round it (`deepest`, from the
// last drawing); at least 200×, for a tree small enough to show every tip
// from the start. A view left deeper by a change of settings stays until
// zoomed out.
const maxZoom = () => Math.max(200, deepest);
function zoomAt(px, py, factor) {
  const k = Math.max(1, Math.min(view.k * factor, Math.max(maxZoom(), view.k)));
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
// the caption label under the pointer, if any (the canvas starts at the
// window's top-left corner)
const labelAt = (e) =>
  captionHits.find((h) => e.clientX >= h.x0 && e.clientX <= h.x1 && e.clientY >= h.y0 && e.clientY <= h.y1);
canvas.addEventListener("click", (e) => {
  const hit = dragged ? null : labelAt(e);
  if (!hit) return;
  if (hit.root) settings.showRoot = !settings.showRoot;
  else if (settings.hiddenRanks.has(hit.name)) settings.hiddenRanks.delete(hit.name);
  else settings.hiddenRanks.add(hit.name);
  refreshControls();   // the rank types follow
  update();
});
canvas.addEventListener("pointermove", (e) => (canvas.style.cursor = labelAt(e) ? "pointer" : ""));
canvas.addEventListener("dblclick", (e) => {
  if (labelAt(e)) return;
  view.k = 1;
  view.x = view.y = 0;
  update();
});
