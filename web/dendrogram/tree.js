// The tree: its structure for the ranks and groups shown (see
// treeStructure), the order its items open in as the room grows, where they
// go (treeOrder, treeRoom, treeFlow) and how they move from one flow to the
// next (treeMove), and its lines and arcs, walked where they show and drawn
// (treeBranches, drawTree); the view and the part of it in the window
// (viewWindow), and the taxa on screen (onScreen).

import { TURN, below, ease, easeOut, turnFrom } from "./util.js";
import { DATES, TRAITS, settings } from "./settings.js";
import { data } from "../data.js";
import { OTHER_GREY, isNeutral, shown, theme } from "./colors.js";

// The principal ranks of botanical nomenclature: the main ranks (they set the
// ring spacings), flush in the ranks' panel.
export const MAIN_RANKS = ["kingdom", "phylum", "class", "order", "family", "genus", "species"];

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
export function ladderOrder({ inf, parent, n_leaves }) {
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
// whether it is a main rank (one of MAIN_RANKS), whether it is hidden, and
// its place among the ranks in the tree (`index`, undefined when it has
// none; with the rank layout, its ring).
// The first, the root's, is hidden unless settings.showRoot, but stays in the
// tree, at the centre: its lines from the centre are then left out, the root
// kept. This is the one place that tells the first rank from the others. The
// taxa are counted once per data.
const rankCounts = new WeakMap();   // level column → taxa per rank
// The ring the tree's lines start from: the centre with the root's rank
// shown (see settings.showRoot, and presentRanks), else the first ring, the
// root's children's lines from the centre left out.
export const innerRing = () => (settings.showRoot ? 0 : 1);
export function presentRanks({ inf, level }) {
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
  let index = 0;
  ranks.forEach((rank, i) => {
    if (i === 0 || !rank.hidden) rank.index = index++;
  });
  return ranks;
}

// The species in each clade per value of TRAITS[kind] (K, inf[kind].length,
// to a node: node i's from i * K on, in the list's order), and how many have
// any (`total`): a species with none counted in none; with several (a mask),
// in each. Worked out once per data.
const traitTallies = new WeakMap();   // trait column → the tallies
export function speciesTallies(data, kind) {
  const values = data[TRAITS[kind].column];
  if (!traitTallies.has(values)) {
    const { inf, parent, level } = data, { mask } = TRAITS[kind];
    const n = inf.count, K = inf[kind].length, species = inf.ranks.indexOf("species");
    const counts = new Uint32Array(n * K), total = new Uint32Array(n);
    // children come after their parent: walking backwards completes each
    // clade before adding it to its parent's
    for (let i = n - 1; i >= 0; i--) {
      if (level[i] === species) {
        const v = values[i];
        for (let k = 0; k < K; k++) if (mask ? (v >> k) & 1 : v === k) counts[i * K + k]++;
        if (mask ? v : v < K) total[i]++;
      }
      const p = parent[i];
      if (p < 0) continue;
      for (let k = 0; k < K; k++) counts[p * K + k] += counts[i * K + k];
      total[p] += total[i];
    }
    traitTallies.set(values, { counts, total });
  }
  return traitTallies.get(values);
}

// Radius of each of the tree's `rings` (see treeStructure) as a fraction of
// the outer radius: the root at the centre (0), the first ring round it at
// settings.innerRadius and the last on the rim (1). The band between the
// first ring and the rim is shared out in steps of equal distance: one per
// ring after the first and, with the rank layout (ring i: ranks[i]'s),
// settings.mainGap more into a main rank. With the rank layout the rings are
// spaced over every rank present (`ranks`, see presentRanks), hidden or not,
// and only the shown ones' kept, so hiding a rank leaves the others in place.
export function ringRadii(ranks, rings) {
  const byRank = settings.layout === "ranks", count = byRank ? ranks.length : rings;
  let radii = [0];
  if (count >= 2) {
    // each ring's place in the band, the centre aside, the first at 0
    const p = [0];
    for (let i = 2; i < count; i++) p.push(p[p.length - 1] + (byRank && ranks[i].main ? 1 + settings.mainGap : 1));
    // from the share of the band inside each ring (first ring 0, rim 1) to
    // its radius; a lone ring goes on the rim
    const span = p[p.length - 1], inner = settings.innerRadius;
    radii = [0, ...p.map((x) => (span > 0 ? inner + (x / span) * (1 - inner) : 1))];
  }
  return byRank ? radii.filter((_, i) => ranks[i].index !== undefined) : radii;
}

// The tree over the shown ranks: per node its rank (its place in `ranks`),
// its ring and the deepest ring in
// its subtree, its tips, its children in drawing order (see ladderOrder),
// and the bundles they make, halved and halved again (see treeBranches). Rows are in tree order (parents first, each clade
// contiguous: rows x … end[x] - 1); row 0 is the root. A node at a rank not
// in `ranks` is left out: its children go to its nearest shown ancestor,
// taking its place among their new siblings, and the tips are
// counted again (a shown node with no shown children is one). A node in a
// group of `hiddenGroups` is left out with its subtree (a group is a
// whole subtree); a node of no group is kept when something below it is, or
// when nothing below it belongs to a group; nothing is kept below a node left
// out, and the root is always kept. A node's ring is its rank's, or with
// `depth`, one out from its parent's (the root's: the centre, 0), so that
// a ring holds taxa of any rank; `rings`, how many there are. And per rank,
// the rows of its nodes, in order (`atRank`), to count its taxa. Its items'
// traits and dates, worked out when first drawn: see treeTraits and
// treeDates.
export function treeStructure(data, ranks, hiddenGroups, depth) {
  const { inf, parent, level, group: nodeGroup, n_leaves } = data;
  const n = inf.count;
  const rankOf = new Int16Array(inf.ranks.length + 1).fill(-1);   // -1: hidden
  ranks.forEach((rank, i) => (rankOf[rank.level] = i));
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
  const rank = new Int16Array(n), ring = new Int16Array(n), nodeMax = new Int16Array(n);
  const shown = new Int32Array(n);   // nearest shown ancestor-or-self
  const up = new Int32Array(n);      // parent among the shown nodes (-1: none)
  for (let i = 0; i < n; i++) {
    if (parent[i] >= 0 && !keep[parent[i]]) keep[i] = 0;
    rank[i] = ring[i] = nodeMax[i] = keep[i] ? rankOf[level[i]] : -1;
    if (!keep[i]) { shown[i] = up[i] = -1; continue; }   // nor anything below
    const p = parent[i] >= 0 ? shown[parent[i]] : -1;
    shown[i] = rank[i] >= 0 ? i : p;
    up[i] = rank[i] >= 0 ? p : -1;
    // (parents come first: the parent's ring is known)
    if (depth && up[i] >= 0) ring[i] = nodeMax[i] = ring[up[i]] + 1;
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
  const byRank = childLists(rank, ranks.length);
  const atRank = ranks.map((_, r) => byRank.kids.subarray(byRank.first[r], byRank.first[r + 1]));
  const rings = depth ? nodeMax[0] + 1 : ranks.length;
  // The bundles: each node's children halved, and the halves halved again,
  // each time where the tips on the two sides come nearest to even, down to
  // single children. A half of one child is that child; a longer one is a
  // run, numbered from n on, of kids[runFirst] … kids[runEnd - 1]. Nodes and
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
  let runFirst = new Uint32Array(kids.length), runEnd = new Uint32Array(kids.length), runs = 0;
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
      runEnd[runs] = k1;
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
    for (; r < runs; r++) split(n + r, runFirst[r], runEnd[r]);
  }
  [runFirst, runEnd] = [runFirst.slice(0, runs), runEnd.slice(0, runs)];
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
  return { rank, ring, rings, maxRing, tips, first, kids, lo: lo.slice(0, items), hi: hi.slice(0, items),
    outer: outer.slice(0, items), from: from.slice(0, items), runFirst, runEnd, group,
    noGroup: inf.no_group, end, atRank };
}

// Per item of tree t (see treeStructure), for a kind of TRAITS, the value
// most of its species with any have (`top`, K: none) and the share of those
// that do (`share`, 0 when another value has as many): a node's from its
// clade's species, a run's from those of its halves (numbered after it, so
// walking backwards completes them first); a taxon with no species in it,
// below a species, has its species' (share 1, or 0 when it has several).
// Worked out the first time the tree is drawn by it, kept on the tree.
export function treeTraits(t, kind) {
  t.traits ??= {};
  if (t.traits[kind]) return t.traits[kind];
  const n = t.ring.length, items = t.lo.length, runs = items - n, { lo, hi, kids, runFirst } = t;
  const K = data.inf[kind].length, { counts, total } = speciesTallies(data, kind), { column, mask } = TRAITS[kind];
  const runCounts = new Uint32Array(runs * K), runTotal = new Uint32Array(runs);
  const tallyAt = (x) => (x < n ? [counts, total, x] : [runCounts, runTotal, x - n]);
  for (let h = items - 1; h >= n; h--) {
    const [ca, ta, a] = tallyAt(lo[h]), [cb, tb, b] = tallyAt(hi[h]), r = h - n;
    for (let k = 0; k < K; k++) runCounts[r * K + k] = ca[a * K + k] + cb[b * K + k];
    runTotal[r] = ta[a] + tb[b];
  }
  const top = new Uint8Array(items).fill(K), share = new Float32Array(items);
  for (let x = 0; x < items; x++) {
    const [c, tot, o] = tallyAt(x);
    if (tot[o] > 0) {
      let best = 0, tie = false;
      for (let k = 1; k < K; k++) {
        const d = c[o * K + k] - c[o * K + best];
        if (d > 0) [best, tie] = [k, false];
        else if (d === 0) tie = true;
      }
      [top[x], share[x]] = [best, tie ? 0 : c[o * K + best] / tot[o]];
      continue;
    }
    // no species: a taxon below one, or a run of them, has its species'
    // (the runs' children are siblings, under one species)
    const own = data[column][x < n ? x : kids[runFirst[x - n]]];
    if (mask && own) [top[x], share[x]] = [31 - Math.clz32(own & -own), own & (own - 1) ? 0 : 1];
    else if (!mask && own < K) [top[x], share[x]] = [own, 1];
  }
  return (t.traits[kind] = { top, share });
}
// Per item of tree t, its dates of a kind of DATES, in their units (0:
// unknown): a taxon's own, a run's its newest child's, from its halves as
// the traits. Worked out the first time the tree is drawn by them, kept on
// the tree.
export function treeDates(t, kind) {
  t.dates ??= {};
  if (t.dates[kind]) return t.dates[kind];
  const n = t.ring.length, items = t.lo.length, { lo, hi } = t, day = new Uint16Array(items);
  day.set(data[DATES[kind].column].subarray(0, n));
  for (let h = items - 1; h >= n; h--) day[h] = Math.max(day[lo[h]], day[hi[h]]);
  return (t.dates[kind] = day);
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
// each as wide as its tips: see treeFlow), and `tipAngle`, the angle of one
// tip. The tips are those of `tips`, per item.
function treeLayout(t, share, tips) {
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
  const tipAngle = ((1 - share) * TURN) / tips[0];
  const gapAngle = (share * TURN) / gaps;
  const place = new Map(), starts = [];   // starts: of the nodes the walk is in
  let cursor = gapAngle / 2;
  for (const op of ops) {
    if (op.open !== undefined) starts.push(cursor);
    else if (op.close !== undefined) place.set(op.close, [starts.pop(), cursor]);
    else if (op.gap !== undefined) cursor += gapAngle;
    else place.set(op.block, [cursor, (cursor += tips[op.block] * tipAngle)]);
  }
  return { place, tipAngle };
}

// The lines and arcs to draw of the tree as `drawn`: with its first p items
// of the order open (see treeOrder; `openAt`, each item's place in it), where
// its `flow` puts them (see treeFlow, and treeMove, whose flow works out
// each item once it is `ready`, as it is walked). An item is a node or a run
// of a node's children (see treeStructure). An item not open is drawn as one
// line out to the deepest ring it reaches, in the middle of its sector: a
// bundle of all it holds. Once open, a node draws its own line out to its
// ring, in the middle of the arc over its children (see treeFlow's `line`),
// and the arc there, over its own line and its halves'; a run, only a
// grouping, gives way to its halves. Only items that `seen(from ring, to
// ring, start, end)` says may show are walked into, so a deep zoom walks
// little more than what is on screen.
// lines: each line's angle, from ring, to ring and item, one line's four
// after another's; arcs: each arc's ring, from angle, to angle and item,
// likewise (in one array each, not one per line, as a zoomed-out tree draws
// hundreds of thousands every frame).
export function treeBranches(t, { openAt, p, flow: { a0, a1, mid, line, ready } }, seen) {
  const n = t.ring.length, lines = [], arcs = [];
  // the arc's extent, [first, last], over a line at angle a too
  const reach = (ext, a) => {
    if (a < ext[0]) ext[0] = a;
    if (a > ext[1]) ext[1] = a;
  };
  // h's halves, under the arc `ext`
  const halves = (h, ext) => {
    if (t.lo[h] >= 0) visit(t.lo[h], ext);
    if (t.hi[h] >= 0) visit(t.hi[h], ext);
  };
  // the item h, under the arc `ext`
  const visit = (h, ext) => {
    ready?.(h);
    const from = t.from[h], to = t.maxRing[h];
    if (openAt[h] >= p) {
      lines.push(mid[h], from, to, h);
      reach(ext, mid[h]);
    } else if (h >= n) {
      // off screen, the run's middle stands in for its halves' lines in the arc
      if (seen(from, to, a0[h], a1[h])) halves(h, ext);
      else reach(ext, mid[h]);
    } else {
      lines.push(line[h], from, t.ring[h], h);
      reach(ext, line[h]);
      if (!seen(t.ring[h], to, a0[h], a1[h])) return;
      const own = [line[h], line[h]];
      halves(h, own);
      // (none over a single line: one shorter than rounding, 1e-12 rad, is)
      if (own[1] - own[0] > 1e-12) arcs.push(t.ring[h], own[0], own[1], h);
    }
  };
  // the root, always open, has no line, and its arc, at the centre, is none
  halves(0, [Infinity, -Infinity]);
  return { lines, arcs };
}

// (the colored lines' width, not standing out, × settings.lineWidth)
const COLOR_WIDTH = 1.5;
// The dendrogram: every line and arc of the layout in the window `win` (see
// viewWindow), one stroke per color (colorOf: an item's color, see draw;
// without it all black). In screen px, each line cut to the window's
// distances from the centre and each arc to its angles (see addArc). Lines
// start no further in than the ring `inner`. `drawn`, the tree as drawn
// (see treeBranches): which items are open and where each one's line is.
// What stands out (see pointAt) is stroked over the rest, hoverWidth wide:
// the item `hovered` (null: none), its line and its own arc (the one its
// children's lines leave from, not those), and the lines of the items it is in and, on each one's
// ring, the arc from that line to the next one out; nothing else it holds,
// unless `clade` (a bundle selected, null:
// none), all the lines and arcs drawn inside that item, as the zoom opens
// it (a run's, open, on its node's ring). Or the rank `near` (see rankRings; null: none), the
// lines of its taxa, each from its parent's ring to its own (in a bundle,
// that stretch of the bundle's line, for the first one in it), and their
// arcs.
// Returns what it drew, for pointing at (see treeAt): the centre on screen,
// X and Y; `lines`, each line's item, whether it is a bundle, standing for
// more than its item's own line (1, else 0), and its ends x0, y0, x1, y1,
// one line's six after another's; and `arcs`, each arc's item, r, a0 and a1,
// likewise; in screen px (the angles as on screen, the view's turn added).
export function drawTree(ctx, t, { lines, arcs }, drawn, R, radii, colorOf, win, inner, hovered, near, clade = null) {
  const n = t.ring.length, paths = new Map(), highlights = new Map();
  const hits = { X: win.X, Y: win.Y, lines: [], arcs: [] };
  const open = (h) => drawn.openAt[h] < drawn.p, { line } = drawn.flow;
  const lineage = new Set();   // hovered and the items it is in
  for (let g = hovered ?? -1; g >= 0; g = t.outer[g]) lineage.add(g);
  const inside = clade === null ? () => false : insideOf(t, clade);
  const colorFor = (h) => (colorOf ? colorOf(h) : theme.ink);
  const into = (stroke, color) => {
    let path = stroke.get(color);
    if (!path) stroke.set(color, (path = new Path2D()));
    return path;
  };
  // (the root's, at the centre, is none)
  for (let j = 0; j < arcs.length; j += 4) {
    const ring = arcs[j], from = arcs[j + 1], to = arcs[j + 2], h = arcs[j + 3], r = radii[ring] * R;
    const ofRank = near && t.rank[h] === near.k;
    if (addArc(into(h === hovered || ofRank || inside(h) ? highlights : paths, colorFor(h)), win, r, from, to)) {
      hits.arcs.push(h, win.k * r, from + win.rot, to + win.rot);
    }
  }
  for (let j = 0; j < lines.length; j += 4) {
    const a = lines[j], from = lines[j + 1], to = lines[j + 2], h = lines[j + 3];
    if (to <= inner || !win.spans(a, a)) continue;
    const r0 = Math.max(radii[Math.max(from, inner)] * R, win.rMin), r1 = Math.min(radii[to] * R, win.rMax);
    if (r0 > r1) continue;
    const color = colorFor(h), s = Math.sin(a + win.rot), c = Math.cos(a + win.rot);
    win.radial(into(lineage.has(h) || inside(h) ? highlights : paths, color), r0, r1, s, c);
    if (near && near.to[h] !== RANK_NONE) {
      const s0 = Math.max(r0, radii[near.from[h]] * R), s1 = Math.min(r1, radii[near.to[h]] * R);
      if (s0 < s1) win.radial(into(highlights, color), s0, s1, s, c);
    }
    const sa = win.k * s, ca = win.k * c;
    const bundle = !open(h) && bundled(t, h);
    hits.lines.push(h, bundle ? 1 : 0, win.X + r0 * sa, win.Y - r0 * ca, win.X + r1 * sa, win.Y - r1 * ca);
  }
  // the lineage's arcs (see lineagePath), each node's on its ring from its line
  // to the next one out, from the hovered line in: from the flow rather
  // than the lines drawn, which leave out sectors off screen (none for an
  // open run, which has no line)
  if (hovered !== null && !(hovered >= n && open(hovered))) {
    for (const [g, a, next] of lineagePath(t, drawn, hovered, inner).reverse()) {
      addArc(into(highlights, colorFor(g)), win, radii[t.ring[g]] * R, Math.min(a, next), Math.max(a, next));
    }
  }
  // a run selected, open: on its node's ring, the arc from the node's line
  // across the run's outermost lines (see edgeAngle)
  if (clade !== null && clade >= n && open(clade)) {
    const e0 = edgeAngle(t, clade, drawn, false), e1 = edgeAngle(t, clade, drawn, true);
    const g = parentNode(t, clade), a = line[g];
    if (g >= 0 && t.ring[g] > inner) addArc(into(highlights, colorFor(g)), win, radii[t.ring[g]] * R, Math.min(a, e0, e1), Math.max(a, e0, e1));
  }
  // the colors as the theme shows them (see shown); the lines not standing
  // out, the neutral ones first, faint and thin, then the colored ones,
  // COLOR_WIDTH wider and laid over each other as the theme blends them
  ctx.save();
  for (const [stroke, width] of [[paths, settings.lineWidth], [highlights, settings.hoverWidth]]) {
    const colors = [...stroke.keys()];
    if (stroke === paths) colors.sort((a, b) => isNeutral(b) - isNeutral(a));
    for (const color of colors) {
      const plain = stroke !== paths || isNeutral(color);
      ctx.lineWidth = plain ? width : width * COLOR_WIDTH;
      ctx.globalCompositeOperation = plain ? "source-over" : theme.blend;
      ctx.strokeStyle = color === OTHER_GREY && stroke === paths ? theme.other : shown(color);
      ctx.stroke(stroke.get(color));
    }
  }
  ctx.restore();
  return hits;
}

// The angle of the first (or with `last`, the last) line drawn among the
// halves of run h, open, in the tree as `drawn`: down its first (last)
// halves while open runs, an open node's line or a bundle's middle (see
// drawnAngle).
function edgeAngle(t, h, drawn, last) {
  let g = h;
  while (g >= t.ring.length && drawn.openAt[g] < drawn.p) g = last && t.hi[g] >= 0 ? t.hi[g] : t.lo[g];
  return drawnAngle(drawn, g);
}
// The lineage of drawn item d (not an open run, which has no line) in the
// tree as `drawn`: the nodes it is in whose lines are drawn (ending further
// out than the ring `inner`), from the root out, each as [node, its line's
// angle, the angle of the next line out on the way to d: the next one's, or
// d's own (see drawnAngle, which makes them ready)].
export function lineagePath(t, drawn, d, inner) {
  const path = [];
  let next = drawnAngle(drawn, d);
  for (let g = t.outer[d]; g >= 0; g = t.outer[g]) {
    if (g >= t.ring.length) continue;
    // (the nodes further in end no further out)
    if (t.ring[g] <= inner) break;
    path.unshift([g, drawn.flow.line[g], next]);
    next = drawn.flow.line[g];
  }
  return path;
}

// The rings of the taxa on the way to item h, 1 each: its own (a node's)
// and those of the nodes it is in, and, h not open in the tree as drawn (see
// treeBranches), a bundle, the deepest ring its line reaches; with
// `clade` (see drawTree), of `lines` (the lines drawn, see treeBranches)
// those drawn inside it too; none for null.
export function ringsOf(t, h, { openAt, p }, lines, clade = null) {
  const on = new Uint8Array(t.rings), n = t.ring.length;
  for (let g = h ?? -1; g >= 0; g = t.outer[g]) if (g < n) on[t.ring[g]] = 1;
  if (h !== null && openAt[h] >= p) on[t.maxRing[h]] = 1;
  if (h !== null && clade !== null && lines) {
    const inside = insideOf(t, clade);
    for (let j = 0; j < lines.length; j += 4) if (inside(lines[j + 3])) on[lines[j + 2]] = 1;
  }
  return on;
}
// Whether item h is item s or inside it: in the items' order depth first
// (each item, then its halves' items), at s's place or after it, before the
// first place past the items s holds. The order worked out once per tree,
// kept on it: `first`, each item's place; `end`, the place past its items.
export function insideOf(t, s) {
  if (!t.depthFirst) {
    const items = t.lo.length, first = new Int32Array(items), end = new Int32Array(items), order = new Int32Array(items);
    const stack = [0];
    let count = 0;
    while (stack.length) {
      const h = stack.pop();
      first[h] = count;
      order[count++] = h;
      if (t.hi[h] >= 0) stack.push(t.hi[h]);
      if (t.lo[h] >= 0) stack.push(t.lo[h]);
    }
    // (backwards, an item's halves before it)
    for (let i = count - 1; i >= 0; i--) {
      const h = order[i], a = t.lo[h], b = t.hi[h];
      end[h] = Math.max(i + 1, a >= 0 ? end[a] : 0, b >= 0 ? end[b] : 0);
    }
    t.depthFirst = { first, end };
  }
  const { first, end } = t.depthFirst, from = first[s], to = end[s];
  return (h) => first[h] >= from && first[h] < to;
}

// The node item h is a child of, through the runs it is in (-1: none, the root).
export function parentNode(t, h) {
  let g = t.outer[h];
  while (g >= t.ring.length) g = t.outer[g];
  return g;
}
// Whether item h, drawn as one line, is a bundle: a run, or a node with
// more than its own line (its line drawn out past its ring).
export const bundled = (t, h) => h >= t.ring.length || t.maxRing[h] > t.ring[h];
// The ring item x's point is on: a node's own, a run's where its lines start.
export const pointRing = (t, x) => (x < t.ring.length ? t.ring[x] : t.from[x]);
// A rank shown in the tree (with an index, see presentRanks), by name; none:
// undefined.
export const shownRank = (name) => presentRanks(data).find((r) => r.name === name && r.index !== undefined);

// Per item, the stretch of the line of its first taxon of rank k, from its
// parent's ring (`from`) to its own (`to`; RANK_NONE: none in it), its
// halves' and a node's children's before it: the taxon's own, or in a
// bundle the one nearest the centre (`k`: the rank); and `on`, the rings its
// taxa are on, 1 each (see ringsOf). Kept for the last rank asked, on the
// tree.
const RANK_NONE = 0x7fff;
export function rankRings(t, k) {
  if (t.rankRings?.k === k) return t.rankRings;
  const n = t.ring.length, items = t.lo.length;
  const to = new Int16Array(items).fill(RANK_NONE), from = new Int16Array(items);
  const take = (x, c) => {
    if (to[c] < to[x]) {
      to[x] = to[c];
      from[x] = from[c];
    }
  };
  for (let x = n - 1; x >= 0; x--) {
    if (t.rank[x] === k) {
      to[x] = t.ring[x];
      from[x] = t.from[x];
    } else for (let c = t.first[x]; c < t.first[x + 1]; c++) take(x, t.kids[c]);
  }
  for (let h = items - 1; h >= n; h--) {
    take(h, t.lo[h]);
    take(h, t.hi[h]);
  }
  const on = new Uint8Array(t.rings);
  for (const x of t.atRank[k]) on[t.ring[x]] = 1;
  return (t.rankRings = { k, from, to, on });
}

// Add to `path` the arc of radius r round the centre from angle `from` to
// `to`, in screen px: only its part in the window `win` (see viewWindow), as
// chords that stay within 0.05 px of the circle; none of radius 0. Not as a canvas arc: a
// browser may draw one as cubic curves of up to a quarter turn, off the
// circle by up to 0.03% of its radius (18 px on a ring 66,000 px in radius,
// 330 px at 200×), and deep in a zoom the centre an arc needs is millions of
// px off screen, past what single precision keeps exact.
// Returns whether its circle meets the window at all.
export function addArc(path, win, r, from, to) {
  if (!(r > 0 && r >= win.rMin && r <= win.rMax)) return false;
  const step = Math.sqrt(0.4 / (r * win.k));   // the angle of a chord 0.05 px off
  for (const [a, b] of win.clip(from, to)) {
    const n = Math.max(1, Math.ceil((b - a) / step));
    win.moveTo(path, r, a);
    for (let i = 1; i <= n; i++) win.lineTo(path, r, a + ((b - a) * i) / n);
  }
  return true;
}

// The order the items open in as the room grows (see treeRoom): first the
// root, the nodes above the groups and the runs of their children, so that
// the gaps between the major groups are always there to place (see
// treeLayout); then, of the items that can open (a half of one open, not a
// single taxon), always the one with the most tips, equal ones by number.
// Each opening makes its room by narrowing the rest (see treeFlow). Worked
// out once per tree. Returns `order`, the items in the order they open,
// `openAt`, each one's place in it (NEVER: a single taxon), and `forced`,
// how many open first.
const NEVER = 0x7fffffff;
export function treeOrder(t) {
  const n = t.ring.length, items = t.lo.length, { lo, hi } = t;
  const order = new Int32Array(items), openAt = new Int32Array(items).fill(NEVER);
  let count = 0;
  const open = (h) => {
    openAt[h] = count;
    order[count++] = h;
  };
  // the tips of each item: a run's, its children's (its halves are numbered
  // after it, so walking backwards completes them first)
  const size = new Float64Array(items);
  size.set(t.tips);
  for (let h = items - 1; h >= n; h--) size[h] = size[lo[h]] + size[hi[h]];
  // the root and what is above the groups, parents first: the runs of a node
  // opened first, and its children of no group that have any
  const first = [0];
  for (let i = 0; i < first.length; i++) {
    for (const c of [lo[first[i]], hi[first[i]]]) {
      if (c >= n || (c >= 0 && t.group[c] === t.noGroup && lo[c] >= 0)) first.push(c);
    }
  }
  for (const h of first) open(h);
  // the rest that have halves, the most tips first, of as many the first
  // numbered: one sort, each coming after the item it is a half of (a half
  // has fewer tips, or as many as a node's only child, numbered after it).
  // Counted into place by tips, from the most (`next`: where the next item
  // of as many goes), in number order.
  const rest = (h) => lo[h] >= 0 && openAt[h] === NEVER, most = size[0], next = new Uint32Array(most + 1);
  let total = 0;
  for (let h = 0; h < items; h++) {
    if (!rest(h)) continue;
    next[most - size[h] + 1]++;
    total++;
  }
  for (let s = 1; s <= most; s++) next[s] += next[s - 1];
  const sorted = new Int32Array(total);
  for (let h = 0; h < items; h++) if (rest(h)) sorted[next[most - size[h]]++] = h;
  for (const h of sorted) open(h);
  return { order: order.subarray(0, count), openAt, forced: first.length };
}

// The room the lines drawn need with the first p items of the order open
// (`need[p]`, p from 0; see treeOrder), in line gaps at the outer radius: a
// line needs a line gap at its own end, so the angle of a gap at the radius
// it ends at (`weight`), whatever its length; the root draws none. Opening
// an item swaps its line for its halves', so the need only grows. Worked out
// per tree and rings.
export function treeRoom(t, order, radii) {
  const items = t.lo.length, weight = new Float64Array(items), need = new Float64Array(order.length + 1);
  for (let h = 1; h < items; h++) weight[h] = 1 / radii[t.maxRing[h]];
  for (let i = 0; i < order.length; i++) {
    const h = order[i], a = t.lo[h], b = t.hi[h];
    need[i + 1] = need[i] - weight[h] + weight[a] + (b >= 0 ? weight[b] : 0);
  }
  return { weight, need };
}

// Where the items go with the first p items of the order open (see
// treeBranches), in radians clockwise from the top: each line drawn takes
// its weight's share (see treeRoom) of the circle less the gaps, so that the
// circle is shared out by what is drawn and a clade is as wide as the lines
// it draws; the nodes above the groups, their children and the gaps between
// them placed by the layout (see treeLayout). Per item open or drawn: its
// sector, [a0, a1], and its middle (`mid`), where its line goes as a bundle;
// per node open, where its line meets its ring (`line`), halfway between its
// first and last children's lines (or bundles'), in the middle of the arc
// over them. Written into `into`'s arrays, kept from one flow to the next.
// The order and the room (see treeRoom) from `layout` (see layoutOf), the
// gaps from the settings. In steps (treeFlowSteps), yielding every FLOW_CHUNK
// items, so that a deep zoom's flow, hundreds of thousands of items, can be
// worked out over a few frames while the tree goes on moving (see layoutOf).
export function treeFlow(t, layout, p, into) {
  const steps = treeFlowSteps(t, layout, p, into);
  while (!steps.next().done);
  return into;
}
const FLOW_CHUNK = 8192;
export function* treeFlowSteps(t, { order, openAt, forced, room: { weight } }, p, into) {
  const n = t.ring.length, { lo, hi } = t, { wt, a0, a1, mid, line, edge0, edge1 } = into, share = settings.gapShare;
  // the weight of what each open item draws, its halves first (they open
  // after it)
  for (let i = p - 1; i >= 0; i--) {
    const h = order[i], a = lo[h], b = hi[h];
    if (openAt[a] >= p) wt[a] = weight[a];
    wt[h] = wt[a];
    if (b < 0) continue;
    if (openAt[b] >= p) wt[b] = weight[b];
    wt[h] += wt[b];
    if (i % FLOW_CHUNK === 0) yield;
  }
  const { place, tipAngle: unit } = treeLayout(t, share, wt);
  // each open item's halves one after the other, parents first; where the
  // layout places them (the halves of those that open first), there
  const span = (c, start, placed) => {
    let s = placed ? place.get(c) : undefined;
    if (placed && !s && c >= n) {
      s = [place.get(t.kids[t.runFirst[c - n]])[0], place.get(t.kids[t.runEnd[c - n] - 1])[1]];
    }
    a0[c] = s ? s[0] : start;
    a1[c] = s ? s[1] : start + wt[c] * unit;
    mid[c] = (a0[c] + a1[c]) / 2;
    return a1[c];
  };
  [a0[0], a1[0]] = place.get(0);
  mid[0] = (a0[0] + a1[0]) / 2;
  for (let i = 0; i < p; i++) {
    const h = order[i], end = span(lo[h], a0[h], i < forced);
    if (hi[h] >= 0) span(hi[h], end, i < forced);
    if (i % FLOW_CHUNK === FLOW_CHUNK - 1) yield;
  }
  yield;
  // the lines of the open nodes, children first; per open item the first
  // and last lines among its children (edge0, edge1)
  for (let i = p - 1; i >= 0; i--) {
    const h = order[i], a = lo[h], b = hi[h] >= 0 ? hi[h] : a;
    const first = openAt[a] < p ? edge0[a] : mid[a], last = openAt[b] < p ? edge1[b] : mid[b];
    if (h < n) line[h] = edge0[h] = edge1[h] = (first + last) / 2;
    else {
      edge0[h] = first;
      edge1[h] = last;
    }
    if (i % FLOW_CHUNK === 0 && i > 0) yield;
  }
  return into;
}

// The taxa on screen, per rank, each counted on its own however the tree
// draws it, when any of it is in the w × h window, the panels over it or
// not: a node with a line of its own, when some of its line or
// arc (see drawTree) is; one in a bundle, when some of its stretch of the
// bundle's line is, from its parent's ring out to its own (where its own
// line would go, the bundle opened). A run, no taxon, counts none itself. The root has no line: with `inner` 0 (its
// rank shown, its children's lines reaching in to the centre, see
// innerRing) it counts where they meet, the centre, is in the window. ringR: each ring's radius on
// screen, in px.
export function onScreen(t, hits, w, h, inner, ringR) {
  const counts = new Uint32Array(t.atRank.length), n = t.ring.length;
  // (each taxon counted once: marked with this count's stamp, the marks
  // kept on the tree for the next)
  t.counted ??= { stamp: 0, at: new Uint32Array(n) };
  const stamp = ++t.counted.stamp, counted = t.counted.at;
  const inside = (x, y) => x >= 0 && x <= w && y >= 0 && y <= h;
  // a line: clipped to the window, f from 0 to 1 along it, by each side's
  // bounds in turn (Liang–Barsky)
  let f0, f1;
  // one side's bound (p, q), narrowing f0 … f1; false: wholly outside it
  const bound = (p, q) => {
    if (p === 0) return q >= 0;
    const f = q / p;
    if (p < 0) f0 = Math.max(f0, f); else f1 = Math.min(f1, f);
    return true;
  };
  // (line j of hits.lines, arc j of hits.arcs: their first numbers' places)
  const { X, Y, lines, arcs } = hits;
  const lineIn = (j) => {
    const x0 = lines[j + 2], y0 = lines[j + 3], x1 = lines[j + 4], y1 = lines[j + 5];
    f0 = 0;
    f1 = 1;
    return bound(x0 - x1, x0) && bound(x1 - x0, w - x0) && bound(y0 - y1, y0) && bound(y1 - y0, h - y0) && f0 <= f1;
  };
  // an arc: an end in the window, or a crossing of a side at its angles
  const on = (a, a0, a1) => turnFrom(a, a0) <= a1 - a0;
  // sides x = c (the angle's sine (c - X) / r) and y = c (its cosine (Y - c) / r)
  const sides = [[0, true], [w, true], [0, false], [h, false]];
  // whether the arc's point at angle a, on the side, is at its angles and in the window
  const crosses = (r, a, a0, a1, c, vertical) =>
    on(a, a0, a1) && (vertical ? inside(c, Y - r * Math.cos(a)) : inside(X + r * Math.sin(a), c));
  const arcIn = (j) => {
    const r = arcs[j + 1], a0 = arcs[j + 2], a1 = arcs[j + 3];
    if (inside(X + r * Math.sin(a0), Y - r * Math.cos(a0))) return true;
    if (inside(X + r * Math.sin(a1), Y - r * Math.cos(a1))) return true;
    for (const [c, vertical] of sides) {
      const d = vertical ? c - X : Y - c;
      if (Math.abs(d) > r) continue;
      const base = vertical ? Math.asin(d / r) : Math.acos(d / r);
      if (crosses(r, base, a0, a1, c, vertical) || crosses(r, vertical ? Math.PI - base : -base, a0, a1, c, vertical)) return true;
    }
    return false;
  };
  const add = (x, isIn, j) => {
    if (x < n && counted[x] !== stamp && isIn(j)) {
      counted[x] = stamp;
      counts[t.rank[x]]++;
    }
  };
  // the taxa bundle x holds: a node's clade, or a run's children's,
  // contiguous rows, those of the tree its shown ones
  const rows = (x, each) => {
    const clade = (c) => {
      for (let i = c; i < t.end[c]; i++) if (t.ring[i] >= 0) each(i);
    };
    if (x < n) clade(x);
    else for (let k = t.runFirst[x - n]; k < t.runEnd[x - n]; k++) clade(t.kids[k]);
  };
  // a bundle: the taxa it holds whose stretches of its line meet the part
  // of it in the window, from ra to rb from the centre (the line is radial:
  // the distance goes evenly along it); all of them when all of its line is
  // (theirs starting no further in than it, out from the ring it starts from
  // or the first, and ending no further out than its deepest ring), tallied
  // per rank once per tree
  const holds = (j) => {
    if (!lineIn(j)) return;
    const x = lines[j], r0 = Math.hypot(lines[j + 2] - X, lines[j + 3] - Y), r1 = Math.hypot(lines[j + 4] - X, lines[j + 5] - Y);
    // (a hair of slack for rounding, a ring on the window's edge counted)
    const ra = r0 + f0 * (r1 - r0) - 1e-6, rb = r0 + f1 * (r1 - r0) + 1e-6;
    if (ra <= ringR[Math.max(t.from[x], inner)] && rb >= ringR[t.maxRing[x]]) {
      t.tallies ??= new Map();
      let tally = t.tallies.get(x);
      if (!tally) {
        tally = new Uint32Array(counts.length);
        // (its halves' added up, and a node's own taxon, when both are
        // tallied, as zooming out merges them; else its taxa walked)
        const a = t.tallies.get(t.lo[x]), b = t.tallies.get(t.hi[x]);
        if ((a || t.lo[x] < 0) && (b || t.hi[x] < 0)) {
          for (let r = 0; r < tally.length; r++) tally[r] = (a?.[r] ?? 0) + (b?.[r] ?? 0);
          if (x < n && t.ring[x] >= 0) tally[t.rank[x]]++;
        } else rows(x, (i) => tally[t.rank[i]]++);
        t.tallies.set(x, tally);
      }
      for (let r = 0; r < counts.length; r++) counts[r] += tally[r];
    } else {
      rows(x, (i) => {
        if (ringR[t.ring[i]] >= ra && ringR[t.from[i]] <= rb) counts[t.rank[i]]++;
      });
    }
  };
  for (let j = 0; j < lines.length; j += 6) {
    if (lines[j + 1]) holds(j);
    else add(lines[j], lineIn, j);
  }
  for (let j = 0; j < arcs.length; j += 4) add(arcs[j], arcIn, j);
  if (inner === 0 && inside(X, Y)) counts[t.rank[0]]++;
  return counts;
}

// The room on screen for a circle of radius R, in line gaps at the outer
// radius: the circle less its gaps.
export const screenRoom = (R) => ((1 - settings.gapShare) * TURN * R) / settings.lineGap;
// How many items are open in `layout` at zoom k, for a circle with `room` on
// screen: as many as need no more than that (at least those that always are).
export const openCount = (layout, room, k) => Math.max(layout.forced, below(layout.room.need, room * k) - 1);
// The arrays of a flow of tree t (see treeFlow), of `keys`: per item, but a
// line per node.
const FLOW = ["wt", "a0", "a1", "mid", "edge0", "edge1", "line"];
export const newFlow = (t, keys = FLOW) =>
  Object.fromEntries(keys.map((key) => [key, new Float64Array(key === "line" ? t.ring.length : t.lo.length)]));
// The flow of `layout` with its first p items open: its own, as many open,
// else worked out into a spare one, kept on it, which says what it holds
// (`spareAs`: as many open, of the same room and gaps), so that it is not
// worked out again; flowAtSteps works it out in steps (see treeFlowSteps),
// for a flight planned over frames (see main.js's flyTo).
const spareKey = (layout, p) => `${p}|${layout.radii}|${settings.gapShare}`;
export function flowAt(layout, p) {
  if (p === layout.p) return layout.flow;
  const key = spareKey(layout, p);
  if (layout.spareAs === key) return layout.spare;
  layout.spareAs = null;
  treeFlow(layout.structure, layout, p, (layout.spare ??= newFlow(layout.structure)));
  layout.spareAs = key;
  return layout.spare;
}
export function* flowAtSteps(layout, p) {
  const key = spareKey(layout, p);
  if (p === layout.p || layout.spareAs === key) return;
  layout.spareAs = null;
  yield* treeFlowSteps(layout.structure, layout, p, (layout.spare ??= newFlow(layout.structure)));
  layout.spareAs = key;
}
// The tree part of the way, `e` (0 to 1), from how it flowed (`prev`, with
// pOld items open, its angles turned by `shift` into the view's turn now)
// to how it flows now (pNew open): each line moving from where it was to
// where it goes, those in one only folding into the bundle that holds them
// in the other, closing in on its line as it moves, all the way by FOLD,
// or growing out of it, from there on, so that the tree is drawn with the
// items open in the one before FOLD, in the other from there, never with
// the lines of both. Into `blend`'s arrays, as treeFlow's (see
// treeBranches), the sectors part of the way too, which hold what is in
// them as it moves, and no more, for a move going on from this one (see
// newMove); each item worked out once it is asked for (`ready`, its parents
// first), so that a frame works out only what it draws, not all that is
// open, or, for a move going on from this one, the halves of items `from`
// to `to` of `order` (`all`), parents first as the order has them, in one
// pass without asking. `prev` itself may be a move's tree as drawn not yet
// worked out whole (`lazy`, see newMove): each item of it is then asked for
// before it is read. Returns them as drawn, as `kept` is: { openAt, p,
// flow }, p how many are open.
const FOLD = 0.5;
export function treeMove(t, { openAt, flow, prev, lazy, move: { pOld, pNew, shift } }, e, blend) {
  const n = t.ring.length, both = Math.min(pOld, pNew), most = Math.max(pOld, pNew), { a0, a1, mid, line, done } = blend;
  // (what this frame has worked out: its number in `done`; the root, always
  // open, needs nothing)
  const frame = ++blend.frame;
  done[0] = frame;
  // (what is open in both: from where it was to where it goes)
  const go = (a, b) => a + shift + (b - a - shift) * e;
  // (what is open in one only, folding, as it was, or growing, as it goes:
  // as far from its bundle's line as there, by s)
  const [f, s] = pOld > pNew ? [prev, Math.max(0, 1 - e / FOLD)] : [flow, Math.max(0, (e - FOLD) / (1 - FOLD))];
  // half c of h, h open as drawn: with h's lines, h open in both, else
  // folding into or growing out of h's bundle
  const before = lazy?.ready;
  const half = (h, c) => {
    // (c and the items it is in, as they were drawn)
    before?.(c);
    if (openAt[h] < both) {
      mid[c] = go(prev.mid[c], flow.mid[c]);
      a0[c] = go(prev.a0[c], flow.a0[c]);
      a1[c] = go(prev.a1[c], flow.a1[c]);
    } else {
      const m = mid[h], o = f.mid[h];
      mid[c] = m + (f.mid[c] - o) * s;
      a0[c] = m + (f.a0[c] - o) * s;
      a1[c] = m + (f.a1[c] - o) * s;
    }
    // (a node's own line, likewise)
    if (c < n && openAt[c] < both) line[c] = go(prev.line[c], flow.line[c]);
    else if (c < n && openAt[c] < most) line[c] = mid[c] + (f.line[c] - f.mid[c]) * s;
    done[c] = frame;
  };
  blend.ready = (c) => {
    if (done[c] === frame) return;
    blend.ready(t.outer[c]);
    half(t.outer[c], c);
  };
  // (each half worked out again, as it is the same, rather than asked for)
  blend.all = (order, from, to) => {
    const { lo, hi } = t;
    for (let i = from; i < to; i++) {
      const h = order[i];
      half(h, lo[h]);
      if (hi[h] >= 0) half(h, hi[h]);
    }
  };
  return { openAt, p: e < FOLD ? pOld : pNew, flow: blend };
}
const MOVE_TIME = 350;   // ms, of the tree moving to how it flows again
// The arrays of the flow a move goes from (`prev`, see treeMove), and of
// what it works out into (`blend`), alike, as one becomes the other (see
// newMove).
const MOVE_KEYS = ["a0", "a1", "mid", "line"];
const newBlend = (t) => ({ ...newFlow(t, MOVE_KEYS), done: new Uint32Array(t.lo.length), frame: 0 });
// How far `move` has gone now, 0 to 1 (1 once there, or with none): eased
// in and out, or, going on from another move (`out`), only out, so as not
// to stop between them.
function moveAt(move) {
  const e = move ? (performance.now() - move.start) / MOVE_TIME : 1;
  return e >= 1 ? 1 : move.out ? easeOut(e) : ease(e);
}
// Whether `move` (or none) draws the tree as it goes, past FOLD: what the
// next one waits for, so as to go on from that, not from the lines of the
// tree before.
export const switched = (move) => moveAt(move) >= FOLD;
// The tree as `layout` moves now (see treeMove), or null once there, its
// move cleared.
export function moving(t, layout) {
  const e = moveAt(layout.move);
  if (e >= 1) return (layout.move = null);
  return treeMove(t, layout, e, layout.blend);
}
// A move of `layout` to how it flows now, with p items open (see treeMove),
// to the flow `next` (see treeFlow; null: the flow it has, as many open,
// only the view's turn moving it): from the flow it had, its arrays swapped
// with prev's (or, with no next, copied). Or, moving still, from the tree as
// drawn, frozen where it is (`lazy`): its arrays become prev's, each item of
// it worked out as the move asks for it, and all of it in the frames' spare
// time (see workLazy), as working out every item open, hundreds of
// thousands deep in, would hold up a frame; the arrays it reads freed once
// it is done. A move from a tree not yet worked out whole first finishes
// it, so that no move reads from more than one before it.
export function newMove(t, layout, p, next) {
  layout.prev ??= newBlend(t);
  layout.blend ??= newBlend(t);
  finishLazy(layout);
  const drawn = moving(t, layout);
  if (drawn) {
    const { ready, all } = drawn.flow;
    layout.lazy = { ready, all, i: 0, count: drawn.p, prev: layout.prev, flow: next ? layout.flow : null };
    layout.prev = layout.blend;
    layout.blend = layout.spareBlend ?? newBlend(t);
    layout.spareBlend = null;
  } else {
    for (const key of MOVE_KEYS) {
      if (next) [layout.prev[key], layout.flow[key]] = [layout.flow[key], layout.prev[key]];
      else layout.prev[key].set(layout.flow[key]);
    }
  }
  const pOld = (drawn ?? layout).p;
  if (next) [layout.flow, layout.next] = [next, drawn ? null : layout.flow];
  layout.move = { pOld, pNew: p, shift: 0, start: performance.now(), out: drawn !== null };
}
// The tree a move goes from worked out (see newMove), FLOW_CHUNK items at a
// time until `end` (performance.now()'s; Infinity: all of it), parents
// first; then what it read freed: a blend for the next move, and the flow it
// moved from, for the next flow to be worked out into. Returns whether it is
// done. dropLazy frees them without working it out, once no move needs it.
export function workLazy(layout, end) {
  const z = layout.lazy;
  if (!z) return true;
  while (z.i < z.count) {
    const to = Math.min(z.count, z.i + FLOW_CHUNK);
    z.all(layout.order, z.i, to);
    z.i = to;
    if (performance.now() >= end) return false;
  }
  dropLazy(layout);
  return true;
}
const finishLazy = (layout) => workLazy(layout, Infinity);
export function dropLazy(layout) {
  const z = layout.lazy;
  if (!z) return;
  layout.spareBlend = z.prev;
  if (z.flow) layout.next ??= z.flow;
  layout.lazy = null;
}
// Zoom and pan: screen = world * k + (x, y). Lines keep their on-screen width
// at any zoom, so zooming in separates them instead of thickening them, and
// so does the line gap, so zooming in splits bundles into finer branches.
// rot: the turn of the tree on screen, clockwise, with which the tree,
// flowing again for a new zoom, keeps the taxon under the pointer in place.
export const view = { k: 1, x: 0, y: 0, rot: 0 };
// The part of the plane in the window, around the circle's centre (cx, cy),
// in world px: from rMin to rMax away from the centre and, when the centre
// is off screen, at angles from aMin over aSpan (radians clockwise from the
// top; the whole turn otherwise). `spans(start, end)`: whether the angles
// from start to end meet the window's; `clip(start, end)`: the parts that
// do; `meets(r0, r1, start, end)`: whether the band from r0 to r1 from the
// centre, at those angles, meets the window. `moveTo(path, r, a)` and
// `lineTo(path, r, a)`: to where r from the centre at angle a is on screen,
// in screen px: X + k r sin(a + rot), Y - k r cos(a + rot), (X, Y) the
// centre on screen, k the zoom and rot the view's turn; `radial(path, r0,
// r1, s, c)`: the line from r0 to r1 out, s and c the sine and cosine of
// a + rot, worked out once for both ends. Angles are the tree's, the turn
// left out. The tree is drawn from these points, worked out in double
// precision and all near the screen, so it stays exact at any zoom: world px
// scaled by the canvas would lose precision deep in a zoom in browsers that
// draw in single precision.
export function viewWindow(w, h, cx, cy) {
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
    aMin = mid + Math.min(...off) - view.rot;
    aSpan = Math.max(...off) - Math.min(...off);
  }
  const fromMin = (a) => turnFrom(a, aMin);
  const spans = (start, end) => {
    // (the whole turn in the window: every angle)
    if (aSpan >= TURN) return true;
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
  const k = view.k, X = k * cx + view.x, Y = k * cy + view.y, rot = view.rot;
  const moveTo = (path, r, a) => path.moveTo(X + k * r * Math.sin(a + rot), Y - k * r * Math.cos(a + rot));
  const lineTo = (path, r, a) => path.lineTo(X + k * r * Math.sin(a + rot), Y - k * r * Math.cos(a + rot));
  const radial = (path, r0, r1, s, c) => {
    path.moveTo(X + k * r0 * s, Y - k * r0 * c);
    path.lineTo(X + k * r1 * s, Y - k * r1 * c);
  };
  return { rMin, rMax, spans, clip, meets, moveTo, lineTo, radial, k, X, Y, rot };
}
// The angle in the tree of drawn item h in `layout` (see layoutOf; or as
// drawn while the tree moves, see treeMove): of its line, a taxon open, or
// of its bundle's middle.
export function drawnAngle({ openAt, p, flow }, h) {
  flow.ready?.(h);
  // (a node: an item with a line, see newFlow)
  return h < flow.line.length && openAt[h] < p ? flow.line[h] : flow.mid[h];
}
