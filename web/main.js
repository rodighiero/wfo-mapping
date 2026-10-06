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
// Pointing at a line or arc names its taxon (or bundle) and strokes its
// clade and lineage over the rest, marking the rings and leaders of the
// ranks they have taxa on (see pointAt).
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
  hoverWidth: 1.6,      // px, the lines of the clade pointed at, and its ranks' rings and leaders (see pointAt)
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
// the controls after it join; with `below` too, the section follows the one
// before it without a rule between them (as the first follows the panel's
// title). A control without `label` has none: its section's title says what
// it is.
// Sliders with `log` move in equal ratios, not equal steps, and round to two
// significant digits: as fine at 0.1 as at 100.
const CONTROLS = [
  { section: "Tree", key: "lineGap", label: "line spacing", min: 0.5, max: 50, log: true },
  { key: "gapShare", label: "group gaps", min: 0, max: 0.5, step: 0.01 },
  { key: "lineWidth", label: "line width", min: 0.1, max: 3, step: 0.05 },
  { key: "hoverWidth", label: "selection width", min: 0.1, max: 6, step: 0.05 },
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

const TURN = 2 * Math.PI;   // a full turn, in radians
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
const NAME_FONT = `${LABEL_SIZE}px ${FONT_FAMILY}`, MAIN_FONT = `600 ${NAME_FONT}`;   // MAIN_RANKS semibold
const COUNT_FONT = `${LABEL_SIZE}px ${MONO_FAMILY}`;
const UNDERLINE_GAP = 2;    // px from a label's baseline down to its leader
const LABEL_BOX = 6;        // px, side of the show/hide box that opens a label
const HIDDEN_GREY = "#999"; // the caption's hidden ranks
const LABEL_INDENT = 10;    // px, indent of a label that is not one of MAIN_RANKS
const BOX_PAD = 3;          // px between the box and the label's text
const COUNT_GAP = 8;        // px between the longest name and the counts' column
const CAPTION_MAX_H = 480;  // px, the caption's tallest
const HOVER_RANK_GREY = "#c8c8c8";   // the rings and leaders of the ranks pointed at: light grey
const HOVER_REACH = 3;      // px, the least distance from a line that still points at it

// The tree's columns. A page loaded while web_export.py replaces the two
// files, or from a stale cache, could pair a binary with another export's
// index and misread every column: refuse a binary of the wrong size, or whose
// SHA-256 does not start with the index's `version` (checked where the
// browser offers hashing: on localhost or https).
async function load() {
  const get = (file) => fetch(DATA + file, { cache: "no-store" });
  const [inf, buf] = await Promise.all([get("web_inf.json").then((r) => r.json()),
    get("web_int.bin").then((r) => r.arrayBuffer())]);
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
    n_species: col("n_species", Uint32Array),
    n_synonyms: col("n_synonyms", Uint16Array),
    status: col("status", Uint8Array),
    source: col("source", Uint8Array),
    created: col("created", Uint16Array),
    modified: col("modified", Uint16Array),
  };
}

// The children of each of m parents, given each row's parent (-1: none):
// those of p are kids[first[p]] … kids[first[p + 1] - 1], in the order of
// `rows` (row order without).
function childLists(parent, m, rows = null) {
  const first = new Uint32Array(m + 1);
  for (let i = 0; i < parent.length; i++) if (parent[i] >= 0) first[parent[i] + 1]++;
  for (let p = 0; p < m; p++) first[p + 1] += first[p];
  const kids = new Uint32Array(first[m]), fill = first.slice(0, m);
  for (let j = 0; j < parent.length; j++) {
    const i = rows ? rows[j] : j;
    if (parent[i] >= 0) kids[fill[parent[i]]++] = i;
  }
  return { first, kids };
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
    const n = inf.count, { first, kids } = childLists(parent, n);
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
// whether it is a main rank (one of MAIN_RANKS), whether it is hidden, its
// ring in the tree (undefined when it has none), and `toggle()`, which shows
// or hides it. The first, the root's, is hidden unless settings.showRoot,
// but keeps its ring, the centre: its lines from the centre are then left
// out, the root kept. This is the one place that tells the first rank from
// the others. The taxa are counted once per data.
const rankCounts = new WeakMap();   // level column → taxa per rank
function presentRanks({ inf, level }) {
  if (!rankCounts.has(level)) {
    const counts = new Uint32Array(inf.ranks.length + 1);
    for (const l of level) counts[l]++;
    rankCounts.set(level, counts);
  }
  const counts = rankCounts.get(level);
  const ranks = inf.ranks
    .map((name, l) => ({ name, level: l, count: counts[l], main: MAIN_RANKS.includes(name),
      hidden: settings.hiddenRanks.has(name) }))
    .filter((r) => r.count > 0);
  ranks[0].hidden = !settings.showRoot;
  let ring = 0;
  ranks.forEach((rank, i) => {
    if (i === 0 || !rank.hidden) rank.ring = ring++;
    rank.toggle = i === 0 ? () => (settings.showRoot = !settings.showRoot)
      : () => settings.hiddenRanks[rank.hidden ? "delete" : "add"](rank.name);
  });
  return ranks;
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
// its subtree, its tips, its children in drawing order (see ladderOrder),
// and the bundles they make, halved and halved again (see treeBranches). Rows are in tree order (parents first, each clade
// contiguous: rows x … end[x] - 1); row 0 is the root. A node at a rank not
// in `ranks` is left out: its children go to its nearest shown ancestor,
// taking its place among their new siblings, and the tips are
// counted again (a shown node with no shown children is one). A node in a
// group of `hiddenGroups` is left out with its subtree (a group is a
// whole subtree); a node of no group is kept when something below it is, or
// when nothing below it belongs to a group; nothing is kept below a node left
// out, and the root is always kept. And per ring, the rows of its nodes, in
// order (`atRing`), to count a clade's taxa without walking it.
function treeStructure({ inf, parent, level, group: nodeGroup, n_leaves }, ranks, hiddenGroups) {
  const n = inf.count;
  const ringOf = new Int16Array(inf.ranks.length + 1).fill(-1);   // -1: hidden
  ranks.forEach((rank, i) => (ringOf[rank.level] = i));
  const groupShown = inf.groups.map((name) => !hiddenGroups.has(name));
  const keep = new Uint8Array(n), grouped = new Uint8Array(n);   // grouped: it or a descendant has a group
  const end = new Uint32Array(n);
  for (let i = n - 1; i >= 0; i--) {
    if (nodeGroup[i] !== inf.no_group) {
      keep[i] = groupShown[nodeGroup[i]] ? 1 : 0;
      grouped[i] = 1;
    } else if (!grouped[i]) keep[i] = 1;
    if (!end[i]) end[i] = i + 1;   // a leaf
    const p = parent[i];
    if (p < 0) continue;
    if (keep[i]) keep[p] = 1;
    if (grouped[i]) grouped[p] = 1;
    if (end[i] > end[p]) end[p] = end[i];
  }
  keep[0] = 1;
  const ring = new Int16Array(n), nodeMax = new Int16Array(n);
  const shown = new Int32Array(n);   // nearest shown ancestor-or-self
  const up = new Int32Array(n);      // parent among the shown nodes (-1: none)
  for (let i = 0; i < n; i++) {
    if (parent[i] >= 0 && !keep[parent[i]]) keep[i] = 0;
    ring[i] = nodeMax[i] = keep[i] ? ringOf[level[i]] : -1;
    if (!keep[i]) { shown[i] = up[i] = -1; continue; }   // nor anything below
    const p = parent[i] >= 0 ? shown[parent[i]] : -1;
    shown[i] = ring[i] >= 0 ? i : p;
    up[i] = ring[i] >= 0 ? p : -1;
  }
  const { first, kids } = childLists(up, n, ladderOrder({ inf, parent, n_leaves }));
  // children come after their parent, so walking backwards completes each
  // subtree before its root
  const tips = new Uint32Array(n);
  for (let i = n - 1; i >= 0; i--) {
    if (ring[i] < 0) continue;
    if (first[i] === first[i + 1]) tips[i] = 1;
    const p = up[i];
    if (p < 0) continue;
    tips[p] += tips[i];
    if (nodeMax[i] > nodeMax[p]) nodeMax[p] = nodeMax[i];
  }
  const byRing = childLists(ring, ranks.length);
  const atRing = ranks.map((_, r) => byRing.kids.subarray(byRing.first[r], byRing.first[r + 1]));
  // The bundles: each node's children halved, and the halves halved again,
  // each time where the tips on the two sides come nearest to even, down to
  // single children. A half of one child is that child; a longer one is a
  // run, numbered from n on, of kids[runFirst] … kids[runLast]. Nodes and
  // runs are items, numbered as one.
  // lo, hi: an item's two halves, a node's those of all its children (-1:
  // none; a node with one child has it as lo); outer: the item it is a half
  // of (-1: none, the root); from: the ring its line starts from, its
  // node's.
  const at = new Float64Array(kids.length + 1);   // the tips of kids[0] … kids[k - 1]
  for (let k = 0; k < kids.length; k++) at[k + 1] = at[k] + tips[kids[k]];
  // (fewer runs than children: a node of m children has m - 2)
  const cap = n + kids.length;
  const lo = new Int32Array(cap).fill(-1), hi = new Int32Array(cap).fill(-1);
  const outer = new Int32Array(cap).fill(-1), from = new Int16Array(cap);
  let runFirst = new Uint32Array(kids.length), runLast = new Uint32Array(kids.length), runs = 0;
  // where to halve kids[k0] … kids[k1 - 1]: the k that evens the tips best,
  // the first from k0 + 1 with at[k] ≥ mid (at most k1 - 1) or the one before
  const half = (k0, k1) => {
    const mid = (at[k0] + at[k1]) / 2, a = below(at, mid, k0 + 1, k1 - 1);
    return a > k0 + 1 && mid - at[a - 1] <= at[a] - mid ? a - 1 : a;
  };
  // the item for kids[k0] … kids[k1 - 1], a half of item h: the child, or a
  // new run, numbered next, whose halves are found later
  const item = (h, k0, k1) => {
    let x = kids[k0];
    if (k1 - k0 > 1) {
      runFirst[runs] = k0;
      runLast[runs] = k1 - 1;
      x = n + runs++;
    }
    outer[x] = h;
    from[x] = h < n ? ring[h] : from[h];
    return x;
  };
  // item h's halves, of kids[k0] … kids[k1 - 1]
  const split = (h, k0, k1) => {
    const k = half(k0, k1);
    lo[h] = item(h, k0, k);
    hi[h] = item(h, k, k1);
  };
  // each node's children, then its runs in the order they are made, so
  // that a node's runs are numbered together
  for (let x = 0, r = 0; x < n; x++) {
    const k0 = first[x], k1 = first[x + 1];
    if (k1 - k0 === 1) lo[x] = item(x, k0, k1);
    if (k1 - k0 < 2) continue;
    split(x, k0, k1);
    for (; r < runs; r++) split(n + r, runFirst[r], runLast[r] + 1);
  }
  [runFirst, runLast] = [runFirst.slice(0, runs), runLast.slice(0, runs)];
  // per item, its deepest ring and its group (a run's: none if its
  // children's differ); a run's halves are numbered after it, so walking
  // backwards completes them first
  const items = n + runs, maxRing = new Int16Array(items), group = new Uint8Array(items);
  maxRing.set(nodeMax);
  group.set(nodeGroup);
  for (let h = items - 1; h >= n; h--) {
    const a = lo[h], b = hi[h];
    maxRing[h] = Math.max(maxRing[a], maxRing[b]);
    group[h] = group[a] === group[b] ? group[a] : inf.no_group;
  }
  return { ring, maxRing, tips, first, kids, lo: lo.slice(0, items), hi: hi.slice(0, items),
    outer: outer.slice(0, items), from: from.slice(0, items), runFirst, runLast, group,
    noGroup: inf.no_group, end, atRing };
}

// The tree's layout: where each clade goes, in radians clockwise from the
// top. The circle is shared out by tips but for the gaps that keep the major
// groups (flowering plants, ferns, mosses…) apart: `share` of the
// circle, shared out equally among their gaps and the one at the top
// (between the last clade and the first). A gap goes between neighbours
// under a node above the groups (of no group), unless both are of one group,
// as they can be with ranks hidden; gaps below the groups would be too many
// to show. treeBranches draws the lines and arcs from it, at any zoom.
// Returns `place`, the [start, end] of each node above the groups and of
// each of their children (any other node follows from its parent's start,
// each as wide as its tips: see nodeSpans), and `tipAngle`, the angle of one
// tip.
function treeLayout(t, share) {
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
  const tipAngle = ((1 - share) * TURN) / t.tips[0];
  const gapAngle = (share * TURN) / gaps;
  const place = new Map(), starts = [];   // starts: of the nodes the walk is in
  let cursor = gapAngle / 2;
  for (const op of ops) {
    if (op.open !== undefined) starts.push(cursor);
    else if (op.close !== undefined) place.set(op.close, [starts.pop(), cursor]);
    else if (op.gap !== undefined) cursor += gapAngle;
    else place.set(op.block, [cursor, (cursor += t.tips[op.block] * tipAngle)]);
  }
  return { place, tipAngle };
}

// The lines and arcs to draw at the zoom where a line needs `need` room:
// the items that show or open with that much room or more do (see
// treeOpenings). An item is a node or a run of a node's children (see
// treeStructure). An item that shows but has not opened is drawn as one line
// out to the deepest ring it reaches, in the middle of its sector: a bundle
// of all it holds. Once open, a node draws its own line out to its ring, in
// the middle of the arc over its children (see nodeSpans' `line`), and
// the arc there, over its own line and its halves' that show; a run, only a
// grouping, gives way to its halves. Every item keeps its lines at any zoom,
// so zooming in only splits bundles into their halves, and no bundle is
// formed again. Only items that `seen(from ring, to ring, start, end)` says
// may show are walked into, so a deep zoom walks little more than what is on
// screen.
// lines: [angle, from ring, to ring, group, item]; arcs: [ring, from angle,
// to angle, group, item].
function treeBranches(t, { a0, a1, mid, line }, { shows, opens }, need, seen) {
  const n = t.ring.length, lines = [], arcs = [];
  // the arc's extent, [first, last], over a line at angle a too
  const reach = (ext, a) => {
    if (a < ext[0]) ext[0] = a;
    if (a > ext[1]) ext[1] = a;
  };
  // h's halves that show, under the arc `ext`
  const halves = (h, ext) => {
    const a = t.lo[h], b = t.hi[h];
    if (a >= 0 && shows[a] >= need) visit(a, ext);
    if (b >= 0 && shows[b] >= need) visit(b, ext);
  };
  // the item h, which shows, under the arc `ext`
  const visit = (h, ext) => {
    const from = t.from[h], to = t.maxRing[h], group = t.group[h];
    if (opens[h] < need) {
      lines.push([mid[h], from, to, group, h]);
      reach(ext, mid[h]);
    } else if (h >= n) {
      // off screen, the run's middle stands in for its halves' lines in the arc
      if (seen(from, to, a0[h], a1[h])) halves(h, ext);
      else reach(ext, mid[h]);
    } else {
      lines.push([line[h], from, t.ring[h], group, h]);
      reach(ext, line[h]);
      if (!seen(t.ring[h], to, a0[h], a1[h])) return;
      const own = [line[h], line[h]];
      halves(h, own);
      // (none over a single line: one shorter than rounding, 1e-12 rad, is)
      if (own[1] - own[0] > 1e-12) arcs.push([t.ring[h], own[0], own[1], group, h]);
    }
  };
  // the root has no line, and its arc, at the centre, is none
  if (opens[0] >= need) halves(0, [Infinity, -Infinity]);
  return { lines, arcs };
}

// The dendrogram: every line and arc of the layout in the window `win` (see
// viewWindow), one stroke per color (colorOf: a group's color, black for
// none; without it all black). In screen px, each line cut to the window's
// distances from the centre and each arc to its angles (see addArc). Lines
// start no further in than the ring `inner`. The item `hovered` (null: none)
// is stroked again over the rest, hoverWidth wide: its clade, every line and
// arc of an item it holds, and its lineage, the lines of the items it is in
// and, on each one's ring, the arc from that line to the next one out.
// Returns what it drew, for pointing at (see treeAt): the centre on screen,
// X and Y; `lines`, each { h: its item, bundle: whether it stands for more
// than h's own line, x0, y0, x1, y1 }, and `arcs`, each { h, r, a0, a1 }, in
// screen px.
function drawTree(ctx, t, { lines, arcs }, R, radii, colorOf, win, inner, hovered) {
  const n = t.ring.length, paths = new Map(), highlights = new Map(), hits = { X: win.X, Y: win.Y, lines: [], arcs: [] };
  const lineage = new Set();   // hovered and the items it is in
  for (let g = hovered ?? -1; g >= 0; g = t.outer[g]) lineage.add(g);
  const angleOf = new Map();   // the lineage's lines, by item
  const colorFor = (group) => (colorOf ? colorOf(group) : BLACK);
  const into = (stroke, color) => {
    if (!stroke.has(color)) stroke.set(color, new Path2D());
    return stroke.get(color);
  };
  const clade = (h) => hovered !== null && holds(t, hovered, h);
  // (the root's, at the centre, is none)
  for (const [ring, from, to, group, h] of arcs) {
    const r = radii[ring] * R;
    addArc(into(clade(h) ? highlights : paths, colorFor(group)), win, r, from, to);
    if (r > 0 && r >= win.rMin && r <= win.rMax) hits.arcs.push({ h, r: win.k * r, a0: from, a1: to });
  }
  for (const [a, from, to, group, h] of lines) {
    if (lineage.has(h)) angleOf.set(h, a);
    if (to <= inner || !win.spans(a, a)) continue;
    const r0 = Math.max(radii[Math.max(from, inner)] * R, win.rMin), r1 = Math.min(radii[to] * R, win.rMax);
    if (r0 > r1) continue;
    const p = into(lineage.has(h) || clade(h) ? highlights : paths, colorFor(group));
    win.moveTo(p, r0, a);
    win.lineTo(p, r1, a);
    const sa = win.k * Math.sin(a), ca = win.k * Math.cos(a);
    // (a bundle: a run, or a node drawn out past its ring)
    const bundle = h >= n || to > t.ring[h];
    hits.lines.push({ h, bundle, x0: win.X + r0 * sa, y0: win.Y - r0 * ca, x1: win.X + r1 * sa, y1: win.Y - r1 * ca });
  }
  // the lineage's arcs, from the hovered line in: each node's, on its ring,
  // from its line to the last one found further out (runs, open, have none)
  let out = angleOf.get(hovered);
  for (let g = hovered === null ? -1 : t.outer[hovered]; g >= 0 && out !== undefined; g = t.outer[g]) {
    if (g >= n) continue;
    // (the root, without a line, meets its children at the centre)
    const a = g === 0 ? out : angleOf.get(g);
    if (a === undefined) break;
    addArc(into(highlights, colorFor(t.group[g])), win, radii[t.ring[g]] * R, Math.min(a, out), Math.max(a, out));
    out = a;
  }
  for (const [stroke, width] of [[paths, settings.lineWidth], [highlights, settings.hoverWidth]]) {
    ctx.lineWidth = width;
    for (const [color, p] of stroke) {
      ctx.strokeStyle = color;
      ctx.stroke(p);
    }
  }
  return hits;
}

// The rings the item h has taxa on, 1 each, in its lineage (the nodes it is
// in) and its clade (a run's: its children's); none for null.
function ringsOf(t, h) {
  const on = new Uint8Array(t.atRing.length), n = t.ring.length;
  if (h === null) return on;
  for (let g = t.outer[h]; g >= 0; g = t.outer[g]) if (g < n) on[t.ring[g]] = 1;
  // the clade's rows are x … end[x] - 1, each ring's in order
  const clade = (x) => {
    for (let r = t.ring[x]; r <= t.maxRing[x]; r++) {
      if (!on[r] && below(t.atRing[r], t.end[x]) > below(t.atRing[r], x)) on[r] = 1;
    }
  };
  if (h < n) clade(h);
  else for (let k = t.runFirst[h - n]; k <= t.runLast[h - n]; k++) clade(t.kids[k]);
  return on;
}

// Whether the item `outerItem` holds the item h, or is it: whether walking
// out from h, half by half (see treeStructure's `outer`), comes to it.
function holds(t, outerItem, h) {
  for (; h >= 0; h = t.outer[h]) if (h === outerItem) return true;
  return false;
}

// Add to `path` the arc of radius r round the centre from angle `from` to
// `to`, in screen px: only its part in the window `win` (see viewWindow), as
// chords that stay within 0.05 px of the circle; none of radius 0. Not as a canvas arc: a
// browser may draw one as cubic curves of up to a quarter turn, off the
// circle by up to 0.03% of its radius (18 px on a ring 66,000 px in radius,
// 330 px at 200×), and deep in a zoom the centre an arc needs is millions of
// px off screen, past what single precision keeps exact.
function addArc(path, win, r, from, to) {
  if (!(r > 0 && r >= win.rMin && r <= win.rMax)) return;
  const step = Math.sqrt(0.4 / (r * win.k));   // the angle of a chord 0.05 px off
  for (const [a, b] of win.clip(from, to)) {
    const n = Math.max(1, Math.ceil((b - a) / step));
    win.moveTo(path, r, a);
    for (let i = 1; i <= n; i++) win.lineTo(path, r, a + ((b - a) * i) / n);
  }
}

// Measure the caption: per label, its font and indent (its show/hide box and
// the rank's name, one of MAIN_RANKS in semibold, any other rank indented
// under the one before it), and for all, the baseline below a row's top and
// the caption's width, from its left edge to the right of the counts. The
// counts are in mono, right-aligned in a column of their own: the taxa on
// screen, then all of them in brackets (see countText). The column is as
// wide as the widest count can get, every taxon on screen, so it never moves
// as the zoom changes the counts.
function measureCaption(ctx, ranks) {
  // the baseline below the row's top: a glyph's height over the baseline
  // less its height over the top
  ctx.font = NAME_FONT;
  ctx.textBaseline = "alphabetic";
  const overBaseline = ctx.measureText("H").actualBoundingBoxAscent;
  ctx.textBaseline = "top";
  const baseline = overBaseline - ctx.measureText("H").actualBoundingBoxAscent;
  let nameWidth = 0, countWidth = 0;
  const rows = ranks.map((rank) => {
    const font = rank.main ? MAIN_FONT : NAME_FONT, indent = rank.main ? 0 : LABEL_INDENT;
    ctx.font = font;
    nameWidth = Math.max(nameWidth, indent + LABEL_BOX + BOX_PAD + ctx.measureText(rank.name).width);
    ctx.font = COUNT_FONT;
    countWidth = Math.max(countWidth, ctx.measureText(countText(rank.count, rank.count)).width);
    return { font, indent };
  });
  return { rows, baseline, width: nameWidth + COUNT_GAP + countWidth };
}

// Numbers as the page writes them, 382,386.
const num = new Intl.NumberFormat("en").format;

// A label's count: the taxa on screen (null: none can be, for a hidden rank)
// and, in brackets, all the rank holds.
const countText = (seen, total) => `${seen === null ? "–" : num(seen)} (${num(total)})`;

// The angles, [start, end], of every item of the tree, and its middle
// (`mid`), whether or not it is drawn: by the layout where it places them,
// else following one another from their parent's start, each as wide as
// its tips; a run, from its first child's start to its last's end. And
// where a node's line meets its ring (`line`): a leaf's in the middle of its
// sector, any other's halfway between its first and last children's, in the
// middle of the arc over them.
function nodeSpans(t, { place, tipAngle }) {
  const n = t.ring.length, items = t.lo.length;
  const a0 = new Float64Array(items), a1 = new Float64Array(items), mid = new Float64Array(items);
  const line = new Float64Array(n);
  [a0[0], a1[0]] = place.get(0);
  for (let x = 0; x < n; x++) {   // parents first
    let cursor = a0[x];
    for (let k = t.first[x]; k < t.first[x + 1]; k++) {
      const c = t.kids[k], p = place.get(c);
      a0[c] = p ? p[0] : cursor;
      a1[c] = cursor = p ? p[1] : cursor + t.tips[c] * tipAngle;
    }
  }
  for (let x = n - 1; x >= 0; x--) {   // children first
    const k0 = t.first[x], k1 = t.first[x + 1];
    line[x] = k0 === k1 ? (a0[x] + a1[x]) / 2 : (line[t.kids[k0]] + line[t.kids[k1 - 1]]) / 2;
  }
  for (let h = 0; h < items; h++) {
    if (h >= n) {
      a0[h] = a0[t.kids[t.runFirst[h - n]]];
      a1[h] = a1[t.kids[t.runLast[h - n]]];
    }
    mid[h] = (a0[h] + a1[h]) / 2;
  }
  return { a0, a1, mid, line };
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
function treeOpenings(t, { a0: s0, a1: s1, mid, line }, radii) {
  // per item (see treeStructure): its sector, its line as a bundle (in the
  // middle of the sector) and, for a node, once open (see nodeSpans), the ring
  // its lines start from and the deepest it reaches, and the item it is a
  // half of
  const n = t.ring.length, items = t.lo.length, { lo, hi, from, maxRing: deep, outer: up } = t;
  const shows = new Float64Array(items), opens = new Float64Array(items);
  shows[0] = Infinity;   // the root, which has no line
  // Rooms within EPS of each other (in units of the outer radius, far below
  // a pixel at any zoom) are equal: the rounding of their angles could put
  // either first. Equal rooms go in order round the circle, so that which
  // line takes the room first never turns on rounding.
  const EPS = 1e-9;
  const same = (q, k) => q === k || Math.abs(q - k) <= EPS;
  const fits = (q, k) => q > k || same(q, k);   // whether room q is room k or more
  // whether heap entry (ka, a) comes out before (kb, b): the most room
  // first, equal rooms in order round the circle (then by number)
  const ahead = (ka, a, kb, b) => {
    if (!same(ka, kb)) return ka > kb;
    const ma = mid[a < 0 ? ~a : a], mb = mid[b < 0 ? ~b : b];
    return ma !== mb ? ma < mb : a < b;
  };

  // The nearest a line at angle `qa`, from ring `qf` out to ring `qe`, comes
  // to the lines drawn outside item `out`, or waiting there from further in,
  // by the room between them (their angle apart times the radius where the
  // shorter ends, past ring qf):
  // walking out from `out`, both ways round, through the items beside it,
  // nearest first, and only as far as could come nearer.
  let qa = 0, qf = 0, qe = 0, best = Infinity, skip = -1;
  const meet = (a, end) => {
    const q = Math.abs(qa - a) * radii[Math.min(qe, end)];
    if (q < best) best = q;
  };
  // the items to look into, the next on top, and x's halves onto it, the
  // near one on top (dir -1: the near one is before the far one)
  const stack = new Int32Array(items);
  let top = 0;
  const halves = (x, dir) => {
    const near = dir < 0 ? hi[x] : lo[x], far = dir < 0 ? lo[x] : hi[x];
    if (far >= 0) stack[top++] = far;
    if (near >= 0) stack[top++] = near;
  };
  // the lines in the items on the stack, all on one side of qa (dir -1:
  // before it); none in an item nearer than its edge, at the least radius one of them beside the line could be
  // measured at
  const look = (dir) => {
    while (top) {
      const x = stack[--top];
      if (x === skip) continue;
      if (!(shows[x] > 0)) {
        // waiting for room: its place is kept from lines that start further out
        if (opens[up[x]] > 0 && from[x] < qf && deep[x] > qf) meet(mid[x], deep[x]);
        continue;
      }
      if (from[x] >= qe || deep[x] <= qf) continue;   // none beside it
      const r = radii[Math.min(qe, Math.max(qf, from[x]) + 1)];
      if (Math.abs(qa - (dir < 0 ? s1[x] : s0[x])) * r >= best) continue;
      if (!(opens[x] > 0)) {   // one line, a bundle
        meet(mid[x], deep[x]);
        continue;
      }
      if (x < n && t.ring[x] > qf) meet(line[x], t.ring[x]);   // a node's own line
      halves(x, dir);
    }
  };
  const nearest = (out, a, f, e) => {
    qf = f;
    qe = e;
    best = Infinity;
    for (let dir = -1; dir <= 1; dir += 2) {
      qa = a;
      let x = out;
      while (x !== 0) {
        const p = up[x], beside = dir < 0 ? (x === hi[p] ? lo[p] : -1) : (x === lo[p] ? hi[p] : -1);
        if (beside >= 0) {
          stack[top++] = beside;
          look(dir);
        }
        if (Math.abs(qa - (dir < 0 ? s0[p] : s1[p])) * radii[qf + 1] >= best) break;
        x = p;
      }
      // round past the top, to the circle's far end: the root's halves, the
      // line seen a turn further round
      if (x !== 0) continue;
      qa = dir < 0 ? a + TURN : a - TURN;
      skip = out;
      halves(0, dir);
      look(dir);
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

  // what may show or open next, the most room first: a binary heap of
  // items, an item to show stored as ~item (an item is in it once at most,
  // to show or, once shown, to open)
  const keys = new Float64Array(items), ids = new Int32Array(items);
  let size = 0;
  const push = (h, k) => {
    let i = size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!ahead(k, h, keys[p], ids[p])) break;
      keys[i] = keys[p];
      ids[i] = ids[p];
      i = p;
    }
    keys[i] = k;
    ids[i] = h;
  };
  // (the top, keys[0] and ids[0], taken off)
  const pop = () => {
    const k = keys[--size], h = ids[size];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= size) break;
      if (c + 1 < size && ahead(keys[c + 1], ids[c + 1], keys[c], ids[c])) c++;
      if (!ahead(keys[c], ids[c], k, h)) break;
      keys[i] = keys[c];
      ids[i] = ids[c];
      i = c;
    }
    keys[i] = k;
    ids[i] = h;
  };
  // a shown item that can open: at most when the item it is in did, which
  // its turn will tell
  const canOpen = (h, k) => {
    if (lo[h] >= 0) push(h, k);
  };
  canOpen(0, Infinity);
  let least = Infinity;
  while (size) {
    const k = keys[0], id = ids[0], h = id < 0 ? ~id : id;
    pop();
    // lines drawn since may have come nearer: then it waits its turn again
    const q = id < 0 ? showRoom(h) : openRoom(h);
    if (!fits(q, k)) {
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
    // its halves (their room from openRoom, just now): the roomier shows
    // (the first round the circle if equal), and the other too if it has the
    // room beside it, else it waits for it
    const [a, b] = halfRoom[1] > halfRoom[0] && !same(halfRoom[0], halfRoom[1]) ? [hi[h], lo[h]] : [lo[h], hi[h]];
    shows[a] = k;
    if (b >= 0) {
      const r = Math.min(halfRoom[a === lo[h] ? 1 : 0], Math.abs(mid[a] - mid[b]) * radii[Math.min(deep[a], deep[b])]);
      if (fits(r, k)) shows[b] = k;
      else push(~b, r);
    }
    canOpen(a, k);
    if (b >= 0 && shows[b] > 0) canOpen(b, k);
  }
  return { shows, opens, least };
}

// How many of the sorted `list` are below v; with lo and hi, the index of
// the first of list[lo] … list[hi - 1] not below v (hi if none).
function below(list, v, lo = 0, hi = list.length) {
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
function onScreen(t, { a0, a1, line }, R, radii, win, w, h, covers) {
  const counts = new Uint32Array(radii.length);
  // where a box [x0, y0, x1, y1] is: 1 in sight, -1 out of it, 0 both
  const sight = (x0, y0, x1, y1) => {
    if (x1 < 0 || x0 > w || y1 < 0 || y0 > h) return -1;
    let clear = x0 >= 0 && x1 <= w && y0 >= 0 && y1 <= h;
    for (let i = 0; i < covers.length; i++) {
      const c = covers[i];
      if (x0 >= c[0] && x1 <= c[2] && y0 >= c[1] && y1 <= c[3]) return -1;
      if (x1 >= c[0] && x0 <= c[2] && y1 >= c[1] && y0 <= c[3]) clear = false;
    }
    return clear ? 1 : 0;
  };
  // (the points as win.moveTo puts them)
  const { k, X, Y } = win, kR = k * R;
  if (sight(X - kR, Y - kR, X + kR, Y + kR) > 0) {
    t.atRing.forEach((rows, ring) => (counts[ring] = rows.length));
    return counts;
  }
  // the sector's box, from its corners and the outer arc's points furthest
  // up, right, down and left: where it is (see sight)
  const QUARTER = TURN / 4;
  const boxIn = (x) => {
    const kr0 = k * (radii[t.ring[x]] * R), kr1 = k * (radii[t.maxRing[x]] * R);
    const sa = Math.sin(a0[x]), ca = Math.cos(a0[x]), sb = Math.sin(a1[x]), cb = Math.cos(a1[x]);
    // from the centre, y up
    let x0 = Math.min(kr0 * sa, kr0 * sb, kr1 * sa, kr1 * sb), x1 = Math.max(kr0 * sa, kr0 * sb, kr1 * sa, kr1 * sb);
    let y0 = Math.min(kr0 * ca, kr0 * cb, kr1 * ca, kr1 * cb), y1 = Math.max(kr0 * ca, kr0 * cb, kr1 * ca, kr1 * cb);
    for (let a = Math.ceil(a0[x] / QUARTER) * QUARTER; a < a1[x]; a += QUARTER) {
      const px = kr1 * Math.sin(a), py = kr1 * Math.cos(a);
      x0 = Math.min(x0, px); x1 = Math.max(x1, px);
      y0 = Math.min(y0, py); y1 = Math.max(y1, py);
    }
    return sight(X + x0, Y - y1, X + x1, Y - y0);
  };
  for (const stack = [0]; stack.length;) {
    const x = stack.pop(), r = radii[t.ring[x]] * R;
    // past the window, and so is everything below
    if (!win.meets(r, radii[t.maxRing[x]] * R, a0[x], a1[x])) continue;
    const box = t.first[x] < t.first[x + 1] ? boxIn(x) : 0;
    if (box < 0) continue;
    if (box > 0) {
      // the clade's rows, x … end[x] - 1
      for (let ring = t.ring[x]; ring <= t.maxRing[x]; ring++) {
        counts[ring] += below(t.atRing[ring], t.end[x]) - below(t.atRing[ring], x);
      }
      continue;
    }
    const px = X + k * r * Math.sin(line[x]), py = Y - k * r * Math.cos(line[x]);
    if (sight(px, py, px, py) > 0) counts[t.ring[x]]++;
    for (let j = t.first[x]; j < t.first[x + 1]; j++) stack.push(t.kids[j]);
  }
  return counts;
}

// The tree's layout and its spans, kept while nothing they depend on changes
// (the tree, the gaps), and when its items open, kept while the rings stay
// put too, so zooming and panning only walk them again (see treeBranches).
// Working out the openings takes a few hundred ms: while the gaps or the
// rings keep changing (a slider dragged), the last ones stand in, and they
// are worked out again once the sliders have stayed put for a moment.
// Returns { spans, openings }.
let kept = {}, changed = 0, timer;   // changed: when the rings or gaps last did
function layoutOf(structure, radii) {
  if (kept.structure !== structure || kept.gapShare !== settings.gapShare) {
    const spans = nodeSpans(structure, treeLayout(structure, settings.gapShare));
    kept = { structure, gapShare: settings.gapShare, spans, openings: kept.structure === structure ? kept.openings : null };
  }
  const key = radii.join();   // (a new layout has none)
  if (kept.key !== key) {
    if (kept.openings && performance.now() - changed < 300) {
      clearTimeout(timer);
      timer = setTimeout(update, 300);
    } else {
      kept.openings = treeOpenings(structure, kept.spans, radii);
      kept.key = key;
    }
    changed = performance.now();
  }
  return kept;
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
// do; `meets(r0, r1, start, end)`: whether the band from r0 to r1 from the
// centre, at those angles, meets the window. `moveTo(path, r, a)` and
// `lineTo(path, r, a)`: to where r from the centre at angle a is on screen,
// in screen px: X + k r sin a, Y - k r cos a, (X, Y) the centre on screen
// and k the zoom. The tree is drawn from these points, worked out in double
// precision and all near the screen, so it stays exact at any zoom: world px
// scaled by the canvas would lose precision deep in a zoom in browsers that
// draw in single precision.
function viewWindow(w, h, cx, cy) {
  const m = 2;   // px of margin, for the lines' width
  const x0 = (-m - view.x) / view.k - cx, x1 = (w + m - view.x) / view.k - cx;
  const y0 = (-m - view.y) / view.k - cy, y1 = (h + m - view.y) / view.k - cy;
  const rMin = Math.hypot(Math.max(x0, 0, -x1), Math.max(y0, 0, -y1));
  const rMax = Math.hypot(Math.max(-x0, x1), Math.max(-y0, y1));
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
  const meets = (r0, r1, start, end) => r0 <= rMax && r1 >= rMin && spans(start, end);
  const k = view.k, X = k * cx + view.x, Y = k * cy + view.y;
  const moveTo = (path, r, a) => path.moveTo(X + k * r * Math.sin(a), Y - k * r * Math.cos(a));
  const lineTo = (path, r, a) => path.lineTo(X + k * r * Math.sin(a), Y - k * r * Math.cos(a));
  return { rMin, rMax, spans, clip, meets, moveTo, lineTo, k, X, Y };
}
// Where the last drawing put each caption label, in screen px.
let captionHits = [];
// What the last drawing put of the tree, in screen px (see drawTree; null:
// no tree), and the item the pointer is on (null: none; see treeAt).
let treeHits = null, hovered = null;
// The caption's measurements (see measureCaption), kept until the fonts load.
let caption = null;

// allRanks: every rank present, for the caption and, those with a ring, the
// rings and the tree (radii: theirs); the tree's `layout` (see layoutOf).
// The canvas fills the window, the panel floating over it in `panelBox` (its
// bounding rectangle).
function draw(canvas, allRanks, radii, structure, layout, panelBox) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  // (sizing the canvas resets it, even to the size it has)
  if (canvas.width !== Math.trunc(w * dpr) || canvas.height !== Math.trunc(h * dpr)) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  const ctx = canvas.getContext("2d");
  // everything in screen px (see viewWindow)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  // The circle fills the window, in its middle, behind the caption on the
  // right and the panel on the left: the caption has one label per row, in
  // rank order from the top down (kingdom on the first row).
  const margin = 24;
  caption ??= measureCaption(ctx, allRanks);
  const { rows, baseline, width: captionW } = caption;
  const rowH = LABEL_SIZE * LINE_HEIGHT, lineH = rowH + ROW_GAP;
  // (at least a pixel: a window too small for the circle must not make it
  // negative, which the canvas refuses to draw)
  const R = Math.max(1, Math.min(w, h) / 2 - margin);
  const cx = w / 2, cy = h / 2;
  const win = viewWindow(w, h, cx, cy);

  // the rings the item pointed at has taxa on (see ringsOf), whose rings
  // and leaders stand out
  const marked = ringsOf(structure, hovered);
  const markedRank = (rank) => rank.ring !== undefined && marked[rank.ring] === 1;
  // a ring's color, or a leader's, black at its opacity or, when marked,
  // light grey; and its width, when marked the selection's
  const rankColor = (opacity, mark) => (mark ? HOVER_RANK_GREY : `rgba(0, 0, 0, ${opacity})`);
  const rankWidth = (mark) => (mark ? settings.hoverWidth : settings.rankWidth);

  // rings on the same radii as the tree's arcs (below one device pixel a line
  // is drawn faded rather than thinner)
  if (settings.showRanks) {
    for (const mark of [0, 1]) {
      const rings = new Path2D();
      ctx.lineWidth = rankWidth(mark);
      radii.forEach((r, ring) => { if (marked[ring] === mark) addArc(rings, win, r * R, 0, TURN); });
      ctx.strokeStyle = rankColor(settings.ringOpacity, mark);
      ctx.stroke(rings);
    }
  }

  // The caption's place on screen, and its white backing, for when the tree
  // is zoomed under it.
  // the rows spread evenly down the circle's height, from its top to its
  // bottom, or to above the panel when that comes first and reaches under
  // the caption; at most CAPTION_MAX_H tall, centred on the circle's centre
  // as far as that span allows (rows never closer than lineH)
  const n = allRanks.length;
  const x = w - margin - captionW;
  const captionEnd = panelBox.right > x - 10 ? Math.min(cy + R, panelBox.top - margin) : cy + R;
  const spanH = Math.min(captionEnd - (cy - R), CAPTION_MAX_H);
  const step = n > 1 ? Math.max(lineH, (spanH - rowH) / (n - 1)) : 0;
  const top = Math.max(cy - R, Math.min(cy - spanH / 2, captionEnd - spanH));
  const rowY = (i) => top + i * step;
  const captionH = rowY(n - 1) + rowH - rowY(0);
  const backing = [x - 10, rowY(0) - 8, captionW + 20, captionH + 16];
  // a leader from where each ring crosses the horizontal radius on the right
  // (wherever the zoom puts it) up or down to its label's row, then along the
  // row under the label, as an underline, out to the caption's right edge.
  // In screen px, like the caption.
  const drawLeaders = () => {
    allRanks.forEach((rank, i) => {
      // no ring to lead from: a hidden rank (the root's leads from the centre)
      if (rank.hidden) return;
      ctx.strokeStyle = rankColor(settings.leaderOpacity, markedRank(rank));
      ctx.lineWidth = rankWidth(markedRank(rank));
      const sx = win.X + win.k * radii[rank.ring] * R, y = rowY(i) + baseline + UNDERLINE_GAP;
      ctx.beginPath();
      ctx.moveTo(sx, win.Y);
      ctx.lineTo(sx, y);
      ctx.lineTo(x + captionW, y);
      ctx.stroke();
    });
  };

  // the leaders behind the tree, like the rings
  if (settings.showRanks) drawLeaders();
  const colorOf = settings.colorGroups ? (group) => groupColors[group] ?? BLACK : null;
  // twice the zoom where every taxon has a line of its own (see maxZoom)
  deepest = layout.openings.least > 0 ? (2 * settings.lineGap) / (R * layout.openings.least) : 0;
  if (settings.showTree) {
    // the branches at this zoom, walked only where some of them may show: a
    // line needs a line gap of room on screen
    const seen = (from, to, start, end) => win.meets(radii[from] * R, radii[to] * R, start, end);
    const branches = treeBranches(structure, layout.spans, layout.openings, settings.lineGap / (R * view.k), seen);
    // the root's rank hidden, its lines from the centre are left out: the
    // others start at the first ring, leaving the middle empty
    treeHits = drawTree(ctx, structure, branches, R, radii, colorOf, win, allRanks[0].hidden ? 1 : 0, hovered);
  } else treeHits = null;

  // the taxa on screen, out from under the panel and the caption (when
  // shown), per ring
  const covers = [[panelBox.left, panelBox.top, panelBox.right, panelBox.bottom]];
  if (settings.showRanks) covers.push([backing[0], backing[1], backing[0] + backing[2], backing[1] + backing[3]]);
  const shownCounts = onScreen(structure, layout.spans, R, radii, win, w, h, covers);

  // The lines of context, centred over and under the circle (in the window;
  // see wfoInfo for the one under it): over it, the view (the taxa on
  // screen, as the caption counts them, all accepted, the tree drawing no
  // synonyms nor unchecked names; the ranks and groups shown; the zoom).
  // Both measured at once, then both placed.
  const groupsShown = data.inf.groups.filter((name) => !settings.hiddenGroups.has(name)).length;
  viewInfo.textContent = [
    `${num(shownCounts.reduce((sum, c) => sum + c, 0))} taxa`,
    "0 synonyms", "0 unchecked",
    `${allRanks.filter((rank) => !rank.hidden).length} of ${allRanks.length} ranks`,
    `${groupsShown} of ${data.inf.groups.length} groups`,
    `zoom ${view.k < 10 ? view.k.toFixed(1) : Math.round(view.k)}×`,
  ].join(" · ");
  const viewH = viewInfo.offsetHeight, wfoH = wfoInfo.offsetHeight;
  viewInfo.style.top = `${Math.max(cy - R - 8 - viewH, 8)}px`;
  wfoInfo.style.top = `${Math.min(cy + R + 8, h - 8 - wfoH)}px`;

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
  rows.forEach((row, i) => {
    const rank = allRanks[i], lx = x + row.indent, y = rowY(i);
    const by = y + baseline - LABEL_BOX;   // sitting on the baseline
    ctx.fillStyle = ctx.strokeStyle = rank.hidden ? HIDDEN_GREY : BLACK;
    ctx.strokeRect(lx + 0.375, by + 0.375, LABEL_BOX - 0.75, LABEL_BOX - 0.75);
    ctx.font = row.font;
    ctx.textAlign = "left";
    ctx.fillText(rank.name, lx + LABEL_BOX + BOX_PAD, y + baseline);
    ctx.font = COUNT_FONT;
    ctx.textAlign = "right";
    ctx.fillText(countText(rank.ring === undefined ? null : shownCounts[rank.ring], rank.count), x + captionW, y + baseline);
    captionHits.push({ rank, x0: lx - 1, y0: y - 1, x1: x + captionW + 1, y1: y + rowH });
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
  const syncs = [];         // checkboxes that follow settings changed elsewhere
  const refresh = () => { for (const sync of syncs) sync(); };
  const changed = () => { refresh(); onChange(); };
  // a list's choice: its button (an input of `type`) before its text
  const choice = (list, type, text) => {
    const label = document.createElement("label"), box = Object.assign(document.createElement("input"), { type });
    label.append(box, text);
    list.append(label);
    return [box, label];
  };
  // show (ticked) or hide each of `names`, in the Set settings[key]
  const show = (key, names, shown) => { for (const name of names) settings[key][shown ? "delete" : "add"](name); };
  for (const c of CONTROLS) {
    if (c.section) {
      section = document.createElement("section");
      if (c.below || panel.lastElementChild === header) section.className = "below";
      section.append(Object.assign(document.createElement("h2"), { textContent: c.section }));
      panel.append(section);
    }
    // kind: "check" (the box before its label), "slider" or "list" (the label
    // above its choices)
    let input, output, kind = "list";
    if (c.options || c.types || c.hides) input = Object.assign(document.createElement("span"), { className: "choices" });
    if (c.options) {
      // all the choices in view, one radio button each
      for (const [value, text] of c.options) {
        const [radio] = choice(input, "radio", text);
        Object.assign(radio, { name: c.key, value, checked: settings[c.key] === value });
        radio.addEventListener("change", () => { settings[c.key] = value; changed(); });
      }
    } else if (c.types) {
      // the first rank, the root's, is never hidden, so it is left out
      for (const [text, test] of c.types) {
        const members = lists.ranks.slice(1).filter(test);
        if (!members.length) continue;
        const [box] = choice(input, "checkbox", text);
        box.addEventListener("change", () => { show(c.key, members, box.checked); changed(); });
        syncs.push(() => {
          const hidden = members.filter((name) => settings[c.key].has(name)).length;
          box.checked = hidden === 0;
          box.indeterminate = hidden > 0 && hidden < members.length;
        });
      }
    } else if (c.hides) {
      // one checkbox per name, all in view; the last one ticked stays ticked
      lists[c.hides].forEach((name, i) => {
        const [box, label] = choice(input, "checkbox", name);
        box.checked = !settings[c.key].has(name);
        box.addEventListener("change", () => {
          const others = lists[c.hides].filter((other) => other !== name);
          if (!box.checked && others.every((other) => settings[c.key].has(other))) { box.checked = true; return; }
          show(c.key, [name], box.checked);
          changed();
        });
        if (lists.colors?.[c.hides]) {
          // the name in the group's color while the groups are colored (grey
          // when unticked, as any)
          const color = lists.colors[c.hides][i];
          syncs.push(() => (label.style.color = settings.colorGroups && box.checked ? color : ""));
        }
      });
    } else if (c.min === undefined) {
      kind = "check";
      input = Object.assign(document.createElement("input"), { type: "checkbox", checked: settings[c.key] });
      input.addEventListener("change", () => { settings[c.key] = input.checked; changed(); });
    } else {
      kind = "slider";
      input = Object.assign(document.createElement("input"), { type: "range" });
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
    const row = Object.assign(document.createElement("div"), { className: `control ${kind}` });
    const label = Object.assign(document.createElement("label"), { textContent: c.label, htmlFor: c.key });
    if (kind === "check") row.append(input, label);
    else if (c.label) row.append(label, input);
    else row.append(input);
    if (output) row.append(output);
    section.append(row);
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

const [, data] = await Promise.all([loadSettings(), load()]);
// the taxa's names, one line per row with their WFO IDs, authorship,
// publication, basionyms and links (see web_export.py and field), for
// pointing at the tree:
// fetched after the rest, so as not to hold up the first drawing, and until
// then left out
let names = null;
// (gzipped, unless a server already unzipped it on the way)
fetch(DATA + "web_txt.txt.gz", { cache: "no-store" }).then((r) => r.arrayBuffer())
  .then((buf) => {
    const bytes = new Uint8Array(buf), zipped = bytes[0] === 0x1f && bytes[1] === 0x8b;
    return zipped ? new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).text()
      : new TextDecoder().decode(bytes);
  })
  .then((text) => { names = text.split("\n"); shown = null; pointAt(); }, () => {});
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
    const allRanks = presentRanks(data), ranks = allRanks.filter((rank) => rank.ring !== undefined);
    const key = ranks.map((rank) => rank.level).join() + "|" + [...settings.hiddenGroups].sort().join();
    // (the item pointed at is another tree's: none, until drawing looks again)
    if (key !== structureOf) [structure, structureOf, hovered] = [treeStructure(data, ranks, settings.hiddenGroups), key, null];
    const radii = ringRadii(ranks);
    draw(canvas, allRanks, radii, structure, layoutOf(structure, radii), panel.getBoundingClientRect());
    // (the tree may have moved under the pointer)
    pointAt();
  });
};
const panel = document.getElementById("controls");
const viewInfo = document.getElementById("view-info"), wfoInfo = document.getElementById("wfo-info");
// the line of context under the circle (see draw): WFO, the release and its
// DOI; its names by status, which add up to all it lists; its ranks and
// groups
const [release, doi] = data.inf.source.split(/,\s*/);
wfoInfo.textContent = [
  release, doi,
  `${num(data.inf.names.accepted)} accepted taxa`,
  `${num(data.inf.names.synonym)} synonyms`,
  `${num(data.inf.names.unchecked)} unchecked`,
  `${presentRanks(data).length} ranks`,
  `${data.inf.groups.length} groups`,
].join(" · ");
const refreshControls = buildControls(panel, update,
  { groups: data.inf.groups, ranks: presentRanks(data).map((rank) => rank.name), colors: { groups: groupColors } });
update();
window.addEventListener("resize", update);
// the panel can grow or shrink: keep the caption clear of it
new ResizeObserver(update).observe(panel);
// the canvas draws in the fallback font until its own faces have loaded,
// which nothing else asks for: ask, then measure and draw again
Promise.all([NAME_FONT, MAIN_FONT, COUNT_FONT].map((font) => document.fonts.load(font)))
  .then(() => { caption = null; update(); }, () => {});

// Two-finger scroll or pinch zooms around the pointer, dragging pans,
// double-click resets; clicking a caption label shows or hides its rank;
// pointing at the tree names what is there (see pointAt). Chrome and Firefox report a pinch as a wheel event with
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
  if (dragged) return;
  const hit = labelAt(e);
  if (!hit) {
    pinAt(e.clientX, e.clientY);
    return;
  }
  hit.rank.toggle();
  refreshControls();   // the rank types follow
  update();
});
canvas.addEventListener("pointermove", (e) =>
  (canvas.style.cursor = labelAt(e) || treeAt(e.clientX, e.clientY) ? "pointer" : ""));

// Pointing at the tree: the line or arc nearest the pointer (see treeAt)
// stands for its item, whose clade the drawing strokes over the rest (see
// drawTree) and which hoverInfo names, beside the pointer. Not while
// dragging, nor over the caption. Each drawing looks again (see update), as
// zooming moves the tree under a pointer that stays put. Clicking an item
// pins hoverInfo where it is, with its links (see hoverLinks), until a
// click elsewhere, on the same item again, a double-click or Escape; while
// pinned, pointing elsewhere changes nothing.
const hoverInfo = document.getElementById("hover-info");
let pointer = null;   // where the pointer is over the canvas, in screen px (null: off it, or dragging)
let pinned = null;    // the item pinned, { hit, x, y, tree: the structure it is of } (null: none)
let shown = null;     // what hoverInfo shows, as a key: kept while it does not change
canvas.addEventListener("pointermove", (e) => {
  pointer = e.buttons ? null : { x: e.clientX, y: e.clientY };
  pointAt();
});
canvas.addEventListener("pointerleave", () => {
  pointer = null;
  pointAt();
});
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && pinned) unpin();
});
function unpin() {
  pinned = null;
  pointAt();
}
// a click at (x, y): pin the item there, or unpin
function pinAt(x, y) {
  const hit = treeAt(x, y);
  pinned = hit && !(pinned && pinned.hit.h === hit.h) ? { hit, x, y, tree: structure } : null;
  pointer = { x, y };
  pointAt();
}
function pointAt() {
  // (a tree built again has other items: the pin goes)
  if (pinned && pinned.tree !== structure) pinned = null;
  const at = pinned ?? (pointer && !labelAt({ clientX: pointer.x, clientY: pointer.y })
    ? { hit: treeAt(pointer.x, pointer.y), ...pointer } : null);
  const hit = at?.hit ?? null, h = hit ? hit.h : null;
  if (h !== hovered) {
    hovered = h;
    update();
  }
  hoverInfo.hidden = !hit;
  hoverInfo.classList.toggle("pinned", pinned !== null);
  if (!hit) {
    shown = null;
    return;
  }
  const key = `${h} ${pinned !== null} ${at.x} ${at.y}`;
  if (key === shown) return;
  shown = key;
  const lines = hoverLines(hit).map(([text, className]) =>
    Object.assign(document.createElement("div"), { textContent: text, className }));
  const links = hoverLinks(hit);
  if (links.length && pinned) {
    const row = Object.assign(document.createElement("div"), { className: "links" });
    for (const [label, href] of links) {
      row.append(Object.assign(document.createElement("a"), { textContent: label, href, target: "_blank", rel: "noopener" }));
    }
    lines.push(row);
  } else if (links.length) {
    lines.push(Object.assign(document.createElement("div"), {
      textContent: `click for links to ${links.map(([label]) => label).join(", ")}`, className: "id" }));
  }
  hoverInfo.replaceChildren(...lines);
  // below right of the pointer, or above left where the window ends
  const gap = 12, w = hoverInfo.offsetWidth, h2 = hoverInfo.offsetHeight;
  const x = at.x + gap + w > innerWidth - 8 ? at.x - gap - w : at.x + gap;
  const y = at.y + gap + h2 > innerHeight - 8 ? at.y - gap - h2 : at.y + gap;
  hoverInfo.style.left = `${Math.max(8, x)}px`;
  hoverInfo.style.top = `${Math.max(8, y)}px`;
}

// The line or arc of the last drawing (see drawTree) nearest (x, y), in
// screen px, if within HOVER_REACH of it or half a line gap, whichever is
// further: the line gap keeps lines that far apart (null: none).
function treeAt(x, y) {
  if (!treeHits) return null;
  let best = null, least = Math.max(HOVER_REACH, settings.lineGap / 2);
  for (const hit of treeHits.lines) {
    const dx = hit.x1 - hit.x0, dy = hit.y1 - hit.y0, length2 = dx * dx + dy * dy;
    // the nearest point of the line, f of the way along it
    const f = length2 > 0 ? Math.max(0, Math.min(1, ((x - hit.x0) * dx + (y - hit.y0) * dy) / length2)) : 0;
    const d = Math.hypot(x - hit.x0 - f * dx, y - hit.y0 - f * dy);
    if (d < least) [best, least] = [hit, d];
  }
  // an arc only beside it, at its angles: from the centre, the angle as the
  // layout's (clockwise from the top)
  const ax = x - treeHits.X, ay = y - treeHits.Y, r = Math.hypot(ax, ay), a = Math.atan2(ax, -ay);
  for (const hit of treeHits.arcs) {
    const d = Math.abs(r - hit.r);
    if (d < least && (((a - hit.a0) % TURN) + TURN) % TURN <= hit.a1 - hit.a0) [best, least] = [hit, d];
  }
  return best;
}

// What hoverInfo says of the item a hit stands for (see treeAt), one line
// each, [text, class]: a taxon's name and authorship; its rank and major
// group; its lineage, the shown taxa it is in, from the centre out; its
// counts (the species, tips and accepted taxa in its clade, its children
// shown, the synonyms of its own name); where its name was published; its
// basionym; who curates it, and when WFO added and last changed it; its WFO
// ID. Its status only when not Valid, as nearly all are. A run's: how many of its node's
// children it holds, their rank and species, and the node's lineage. A
// bundle, which zooming in splits, says so. Without the names yet (see
// `names`), only what the binary has.
function hoverLines({ h, bundle }) {
  const t = structure, n = t.ring.length, { inf, level, group, n_leaves, n_species, n_synonyms, status, source } = data;
  const date = (d) => (d ? new Date(d * 86400000).toISOString().slice(0, 10) : "");
  const lines = [];
  const plural = (count, one, many) => `${num(count)} ${count === 1 ? one : many}`;
  // the shown taxa x is in, from the centre out, and x
  const lineage = (x) => {
    const path = [];
    for (let g = x; g >= 0; g = t.outer[g]) if (g < n) path.push(field(g, 0));
    return path.reverse().join(" › ");
  };
  const node = h < n ? h : null;
  let p = h;
  while (p >= n) p = t.outer[p];
  if (node !== null) {
    lines.push([[field(h, 0), field(h, 2)].filter(Boolean).join(" "), "name"]);
    const named = inf.statuses[status[h]];
    lines.push([[inf.ranks[level[h]], inf.groups[group[h]], named !== "Valid" && named].filter(Boolean).join(" · "), ""]);
    if (t.outer[h] >= 0) lines.push([lineage(t.outer[h]), "lineage"]);
    const below = t.end[h] - h - 1, kids = t.first[h + 1] - t.first[h], counts = [];
    if (below > 0) {
      counts.push(`${num(n_species[h])} species`, plural(n_leaves[h], "tip", "tips"), plural(below, "taxon", "taxa") + " below");
    }
    if (kids > 0) counts.push(plural(kids, "child", "children") + " shown");
    if (n_synonyms[h] > 0) counts.push(plural(n_synonyms[h], "synonym", "synonyms"));
    if (counts.length) lines.push([counts.join(" · "), ""]);
    if (field(h, 3)) lines.push([field(h, 3), "published"]);
    if (field(h, 4)) lines.push([`basionym ${field(h, 4)}`, ""]);
    const added = date(data.created[h]), changed = date(data.modified[h]);
    lines.push([[inf.sources[source[h]], added && `added ${added}`, changed && changed !== added && `changed ${changed}`]
      .filter(Boolean).join(" · "), "id"]);
    lines.push([field(h, 1), "id"]);
  } else {
    const k0 = t.runFirst[h - n], k1 = t.runLast[h - n] + 1;
    const levels = new Set();
    let species = 0;
    for (let k = k0; k < k1; k++) {
      levels.add(level[t.kids[k]]);
      species += n_species[t.kids[k]];
    }
    lines.push([`${num(k1 - k0)} of ${num(t.first[p + 1] - t.first[p])} in ${field(p, 0)}`, "name"]);
    lines.push([[[...levels].map((l) => inf.ranks[l]).join(", "), inf.groups[group[p]], `${num(species)} species`]
      .filter(Boolean).join(" · "), ""]);
    lines.push([lineage(p), "lineage"]);
  }
  if (bundle) lines.push(["one line for them all: zoom in to split it", "note"]);
  return lines.filter(([text]) => text);
}

// Field i of node x's line in web_txt.txt.gz (see web_export.py): 0 its
// name, 1 its WFO ID, 2 its authorship, 3 where it was published, 4 its
// basionym, 5 its IPNI ID (less its prefix), 6 a page about it elsewhere
// (* for POWO's for its IPNI ID); "" until the names have loaded, or if
// none.
function field(x, i) {
  return names?.[x]?.split("\t")[i] ?? "";
}

// The pages about the taxon a hit stands for, [label, url] (none for a run,
// or before the names load): WFO's, the one elsewhere (Kew's Plants of the
// World Online for most), and IPNI's.
function hoverLinks({ h }) {
  if (h >= structure.ring.length) return [];
  const links = [], id = field(h, 1), ipni = field(h, 5), page = field(h, 6);
  if (id) links.push(["WFO", `https://www.worldfloraonline.org/taxon/${id}`]);
  if (page === "*" && ipni) links.push(["POWO", `https://powo.science.kew.org/taxon/urn:lsid:ipni.org:names:${ipni}`]);
  else if (/^https?:\/\//.test(page)) links.push([new URL(page).hostname.replace(/^www\./, ""), page]);
  if (ipni) links.push(["IPNI", `https://www.ipni.org/n/${ipni}`]);
  return links;
}
canvas.addEventListener("dblclick", (e) => {
  if (labelAt(e)) return;
  pinned = null;
  view.k = 1;
  view.x = view.y = 0;
  update();
});
