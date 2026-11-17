// WFO radial tree — a radial dendrogram on rank rings, or by depth.
// With the rank layout, one ring per rank present in the data but the first:
// kingdom is the centre, left empty unless shown (its lines then reach in to
// it), and the tree starts at the inner ring, the rings out to the rim (see
// ringRadii); every taxon sits on its rank's ring. With the depth layout,
// every taxon sits one ring out from its parent, whatever its rank, the rings
// equally spaced, so that every branch is one step long (see treeStructure).
// Each taxon's line meets its ring in the middle of the arc over its
// children, and each clade's children go largest first (see ladderOrder).
// The circle is shared out by the lines drawn at the zoom, each with a line
// gap of room at its end: clades without the room for lines of their own
// share one, in bundles that zooming in splits, the largest first, each
// opening narrowing the rest, so that no clade keeps room it does not draw
// in (see treeOrder and treeFlow); zooming, the tree flows again for the
// new zoom at every step in or out, moving there, the taxon under the
// pointer kept in place (see stepped). Gaps keep the major groups apart (see
// treeLayout). Most parameters in `settings`
// can be changed from the settings' panels on the left (which ranks are
// hidden, only in web/settings.json); each change redraws the page.
// Taxa and ranks alike, pointing at one makes it stand out and names it,
// clicking it selects it, standing out until something else is pointed at,
// and tells all of it (see pointAt): a line or arc, its taxon's (or
// bundle's) line and its own arc, whichever is pointed at, and its lineage
// from the centre (the root, the whole tree, only selected from its branch,
// with neither, standing out as nothing); a rank in the ranks' panel, its
// taxa's lines and arcs; either, the rings they are on.
// The search, the panel on the right, looks the taxa up by name or WFO ID,
// and picking one selects it (see pick); its field holds the name of what is
// selected, all of it told under the field, and the buttons beside it zoom
// to it (see flyTo) or unselect it.
// Each change to the settings saves them as the defaults (web/settings.json).
// The page's parts: settings.js (the settings, their controls and saving),
// data.js (the data), colors.js, tree.js (the tree's structure, flow and
// drawing), panels.js (the settings' panels) and util.js; this
// file holds what the page shows and does with them: the drawing (see
// draw), zooming and panning, pointing and selecting, the ranks' list, the
// search, flights (see flyTo) and the inspector.

import { TURN, dayText, ease, num, setText, turnFrom } from "./util.js";
import { CONTROLS, DATES, TRAITS, dateShown, loadSettings, settings, traitShown } from "./settings.js";
import { data, loadData, loadNames, names } from "../data.js";
import { GROUP_PALETTE, OTHER_GREY, TRAIT_COLORS, dateScale, shown as shownColor, showTheme, theme } from "./colors.js";
import { MAIN_RANKS, innerRing, insideOf, lineagePath, addArc, bundled, drawTree, drawnAngle, dropLazy, flowAt, ladderOrder, moving, newFlow, newMove, onScreen, openCount, parentNode, pointRing, presentRanks, rankRings, ringRadii, ringsOf, screenRoom, shownRank, speciesTallies, treeBranches, treeDates, treeFlow, treeFlowSteps, treeOrder, treeRoom, treeStructure, treeTraits, switched, view, viewWindow, workLazy } from "./tree.js";
import { buildControls } from "./panels.js";

const HOVER_REACH = 3;      // px, the least distance from a line that still points at it
const MARGIN = 24;          // px round the circle, at its narrowest
const CONTEXT_GAP = 8;      // px at least over and under each line of context, to the circle and the window's edge
const RING_FADE = 0.5;      // × settings.ringOpacity, the rings unmarked while the lines are colored
// The circle's radius in a w × h window: it fills the window, MARGIN round it,
// and over and under it room for the lines of context (see draw), so that at
// zoom 1 they never cover it (at least a pixel: a window too small for the
// circle must not make it negative, which the canvas refuses to draw).
const circleRadius = (w, h) => {
  const context = Math.max(viewInfo.offsetHeight, wfoInfo.offsetHeight) + 2 * CONTEXT_GAP;
  return Math.max(1, Math.min(w / 2 - MARGIN, h / 2 - Math.max(MARGIN, context)));
};

// The tree's order (see treeOrder), kept while the tree stays the same; its
// room (see treeRoom), while the rings do too; and how many items are open,
// those whose lines need no more room than the circle has on screen at the
// zoom the tree flows for (`flowZoom`, see zoomAt), and where they go (see
// treeFlow), worked out again only when that many change or the gaps do;
// for the tree to move there (`moveNext`, see stepped), when it flows again
// or turns back upright, with the flow it had kept (`prev`) for it to move
// from (`move`, see newMove), or, moving still, the tree as drawn; else a
// move under way goes on, the view's turn added to it
// (see draw). A move's flow is worked out as a job (`job`), a slice a frame
// (see workOn), the tree going on as it was drawn meanwhile, and the move
// made once it is done, what the zoom keeps in place found then (see
// anchorOf), so that a deep zoom's step, hundreds of thousands of items,
// holds up no frame. Returns them, with `deepest`, twice the zoom where
// every item is open.
let kept = {};
function layoutOf(structure, radii, R) {
  if (kept.structure !== structure) kept = { structure, ...treeOrder(structure), p: -1, flow: newFlow(structure) };
  const key = radii.join();
  if (kept.radii !== key) [kept.radii, kept.room, kept.p, kept.job] = [key, treeRoom(structure, kept.order, radii), -1, null];
  const room = screenRoom(R);
  const p = openCount(kept, room, flowZoom), share = settings.gapShare;
  const again = p !== kept.p || kept.share !== share, movable = kept.p >= 0 && kept.share === share;
  if (moveNext && movable && (again || upright)) {
    // (a job for p, unless one is under way; what it keeps in place and
    // whether it turns upright, kept for when it is done)
    if (kept.job?.p !== p || kept.job.again !== again) kept.job = { p, again, next: null, steps: null, anchored: false, upright: false };
    kept.job.anchored ||= anchor !== null;
    kept.job.upright ||= upright;
    [anchor, upright] = [null, false];
  } else if (kept.job && !(movable && kept.job.p === p)) kept.job = null;
  if (!kept.job && again) {
    // flowing again with no move: at once
    kept.move = null;
    dropLazy(kept);
    treeFlow(structure, kept, p, kept.flow);
    [kept.p, kept.share] = [p, share];
  }
  moveNext = false;
  workOn(structure);
  kept.deepest = (2 * kept.room.need[kept.order.length]) / room;
  return kept;
}
// The work a frame does, WORK_BUDGET ms of it at most: the tree a move goes
// from (see newMove) worked out whole, then the job's flow (see layoutOf),
// into the flow that frees (no new one made at every step); the job's move
// made once it is done; another frame asked for while either is left.
const WORK_BUDGET = 3;   // ms
function workOn(structure) {
  if (!kept.move) dropLazy(kept);
  const end = performance.now() + WORK_BUDGET, job = kept.job;
  let done = workLazy(kept, end);
  if (job && done) {
    if (job.again && !job.steps) {
      job.next = kept.next ??= newFlow(structure);
      job.steps = treeFlowSteps(structure, kept, job.p, job.next);
    }
    while (job.steps && performance.now() < end && !(done = job.steps.next().done));
    if (!job.steps || done) {
      kept.job = null;
      // (where the tree is drawn now: what the zoom keeps in place)
      if (job.anchored && zoomedAt) anchor = anchorOf(zoomedAt);
      upright ||= job.upright;
      newMove(structure, kept, job.p, job.next);
      if (job.again) [kept.p, kept.share] = [job.p, settings.gapShare];
    }
  }
  if (kept.job || kept.lazy) update();
}
// The item drawn under the screen point (px, py) and the items it is in, from
// the root, each with its sector now: what zooming keeps in place (see
// anchorTurn). Going down from the root, the half the point's angle is in
// (or nearest, between them), in the tree as drawn (moving, part of the
// way, see moving).
function anchorAt(px, py) {
  const t = structure;
  if (!t || kept.structure !== t) return null;
  const { openAt, p, flow: { a0, a1, ready } } = moving(t, kept) ?? kept;
  const X = view.k * (canvas.clientWidth / 2) + view.x, Y = view.k * (canvas.clientHeight / 2) + view.y;
  const a = turnFrom(Math.atan2(px - X, Y - py) - view.rot, 0), chain = [];
  for (let h = 0; ; ) {
    chain.push([h, a0[h], a1[h]]);
    if (openAt[h] >= p) break;
    const lo = t.lo[h], hi = t.hi[h];
    ready?.(lo);
    if (hi >= 0) ready?.(hi);
    h = hi < 0 || a < (a1[lo] + a0[hi]) / 2 ? lo : hi;
  }
  return { a, chain };
}
// How far to turn the view for the point of the tree under the pointer
// before (see anchorAt) to be back under it: as far across the deepest item
// of its chain drawn or open now as it was across it then.
// An item flown to (`x`, see flyTo) is kept at its angle `a` instead, its
// line or its bundle's.
function anchorTurn({ a, chain, x }) {
  if (x !== undefined) return a - drawnAngleOf(x);
  const { openAt, p, flow: { a0, a1 } } = kept;
  let j = 0;
  while (j < chain.length - 1 && openAt[chain[j][0]] < p) j++;
  const [h, b0, b1] = chain[j], f = b1 > b0 ? (a - b0) / (b1 - b0) : 0.5;
  return a - (a0[h] + f * (a1[h] - a0[h]));
}
let anchor = null;   // what the next drawing keeps under the pointer (see zoomAt)
let flowZoom = 1;    // the zoom the tree flows for (see layoutOf)
let moveNext = false;   // the next flow moves the tree there (see layoutOf)
let upright = false;    // the next drawing turns the tree back upright (see zoomAt)

let deepest = 0;   // twice the zoom where every taxon has a line of its own (see maxZoom)

// What the last drawing put of the tree, in screen px (see drawTree; null:
// no tree).
let treeHits = null;
// The taxa the last drawing put on screen, per rank (see onScreen; null: no
// tree drawn), for the inspector's ranks (see rankLines).
let screenCounts = null;
// What is selected and what stands out (see pointAt), each a rank, { rank:
// its name (each drawing has the ranks anew) }, or a taxon, { x: the item
// clicked or the row picked, hit: what is drawn for it (see treeAt and
// drawnHit) } (null: none).
let selected = null, focus = null;

// allRanks: every rank present; radii: the tree's rings' (see ringRadii).
// The canvas fills the window, the panels floating over it.
function draw(canvas, allRanks, radii, structure) {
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

  // The circle fills the window, in its middle, behind the panels on either
  // side.
  const R = circleRadius(w, h);
  const cx = w / 2, cy = h / 2;
  // the tree at this zoom (see layoutOf), flowing again a step from the
  // last (see stepped), turned to keep what was under the pointer there or
  // what it flies to (see zoomedAt), and panned to put that on its way (see
  // flyTo), drawn again next frame until there
  const flying = fly ? flyZoom() : null;
  if (zoomedAt && stepped(view.k)) [anchor, flowZoom, moveNext] = [anchorOf(zoomedAt), view.k, true];
  const layout = layoutOf(structure, radii, R);
  // (back upright, the shortest way, over what was kept in place: the turn
  // the move makes up for, the one the view takes)
  if (anchor || upright) {
    const turn = upright ? -(turnFrom(view.rot + Math.PI, 0) - Math.PI) : anchorTurn(anchor);
    view.rot = upright ? 0 : view.rot + turn;
    if (layout.move) layout.move.shift -= turn;
  }
  [anchor, upright] = [null, false];
  if (flying !== null) {
    flyPlace(radii, R, cx, cy, flying);
    if (flying < 1) update();
  }
  // landed: FLOW_DELAY later, as after a zoom, the tree flows for the
  // flight's zoom (see settleLater)
  if (flying >= 1) {
    fly = null;
    settleLater();
  }
  // the tree as drawn: as it flows, or part of the way there while it moves
  // (see treeMove), drawn again next frame
  const drawn = moving(structure, layout) ?? layout;
  if (drawn !== layout) update();
  deepest = layout.deepest;
  const win = viewWindow(w, h, cx, cy);
  // the branches at this zoom, walked only where some of them may show
  const seen = (from, to, start, end) => win.meets(radii[from] * R, radii[to] * R, start, end);
  const branches = settings.showTree ? treeBranches(structure, drawn, seen) : null;

  // what stands out: a rank's taxa's lines (see rankRings; none for a rank
  // hidden) or an item's lineage, and the rings they are on (see ringsOf),
  // which stand out too, 1 each
  const k = focus?.rank === undefined ? null : shownRank(focus.rank)?.index ?? null;
  const near = k === null ? null : rankRings(structure, k), item = focus?.hit ?? null;
  const clade = focus?.clade ? focus.x : null;
  const marked = near?.on ?? ringsOf(structure, item?.h ?? null, drawn, branches?.lines, clade);
  // a ring's color, black at its opacity, marked or not (unmarked, RING_FADE
  // of it while the lines are colored, so they stand out); either, the
  // lines' width
  const rankColor = (mark) => `rgba(${theme.ring}, ${mark === 1 ? settings.markOpacity : settings.ringOpacity * (settings.colors === "none" ? 1 : RING_FADE)})`;

  // rings on the same radii as the tree's arcs (below one device pixel a line
  // is drawn faded rather than thinner)
  if (settings.showRanks) {
    for (const mark of [0, 1]) {
      const rings = new Path2D();
      ctx.lineWidth = settings.lineWidth;
      radii.forEach((r, ring) => { if (marked[ring] === mark) addArc(rings, win, r * R, 0, TURN); });
      ctx.strokeStyle = rankColor(mark);
      ctx.stroke(rings);
    }
  }

  // each item's color: its major group's (grey above the groups or in none),
  // or its biome's or continent's when that holds settings.majority of its
  // species (grey: none does, or no species of known biome or range), or its date added or changed, or year published, on its ramp by
  // its step among the taxa's (see dateScale; grey: unknown)
  let colorOf = null;
  if (settings.colors === "groups") {
    colorOf = (h) => groupColors[structure.group[h]] ?? OTHER_GREY;
  } else if (traitShown()) {
    const kind = settings.colors, colors = data.inf[kind].map((name) => TRAIT_COLORS[kind][name] ?? OTHER_GREY);
    const { top, share } = treeTraits(structure, kind);
    colorOf = (h) => (top[h] >= colors.length ? OTHER_GREY : share[h] >= settings.majority ? colors[top[h]] : OTHER_GREY);
  } else if (dateShown()) {
    const day = treeDates(structure, settings.colors), { step, colors } = dateScale(settings.colors);
    colorOf = (h) => (day[h] ? colors[step[day[h]]] : OTHER_GREY);
  }
  // (the root's rank hidden, its lines from the centre are left out: the
  // others start at the first ring, leaving the middle empty)
  treeHits = settings.showTree
    ? drawTree(ctx, structure, branches, drawn, R, radii, colorOf, win, innerRing(), item?.h ?? null, near, clade)
    : null;

  // the taxa on screen, per ring (null: no tree drawn, none), for the line
  // over the circle
  screenCounts = treeHits && onScreen(structure, treeHits, w, h, innerRing(), radii.map((r) => r * R * win.k));

  // The lines of context, centred over and under the circle, each halfway
  // between it and the window's edge (see wfoInfo for the one under it):
  // over it, the view (the taxa on screen, each on its own, bundled or not,
  // all accepted; the ranks of those taxa; no synonyms nor unchecked names, the
  // tree drawing none; set apart, the zoom). Both measured at once, then
  // both placed; again only when the text or the circle changes.
  const text = [
    `${num(screenCounts ? screenCounts.reduce((sum, c) => sum + c, 0) : 0)} taxa`,
    `${screenCounts ? screenCounts.filter((c) => c > 0).length : 0} of ${allRanks.length} ranks`,
    "0 synonyms", "0 unchecked",
  ].join(" · ") + ` — zoom ${view.k < 10 ? view.k.toFixed(1) : Math.round(view.k)}×`;
  if (contextAs === `${text}|${cy}|${R}|${h}`) return;
  contextAs = `${text}|${cy}|${R}|${h}`;
  setText(viewInfo, text);
  const viewH = viewInfo.offsetHeight, wfoH = wfoInfo.offsetHeight;
  viewInfo.style.top = `${Math.max((cy - R - viewH) / 2, 0)}px`;
  wfoInfo.style.top = `${Math.min((cy + R + h - wfoH) / 2, h - wfoH)}px`;
}
let contextAs = "";   // what the lines of context were last placed for (see draw)

await Promise.all([loadSettings(), loadData()]);
// (the names, once fetched, looked up and shown)
// (the field waits for the names, see `names`)
loadNames().then(() => { shown = null; pointAt(); searchInput.disabled = false; }, () => {});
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
    const allRanks = presentRanks(data), ranks = allRanks.filter((rank) => rank.index !== undefined);
    const depth = settings.layout === "depth";
    const key = `${ranks.map((rank) => rank.level).join()}|${[...settings.hiddenGroups].sort().join()}|${depth}`;
    // (what stands out is another tree's: none, until drawing looks again;
    // the taxon selected kept, as its node, unless left out, its rank or
    // major group hidden; the taxon flown to, the zoom keeping none in place)
    if (key !== structureOf) {
      if (fly) settleLater();
      [structure, structureOf, focus, fly] = [treeStructure(data, ranks, settings.hiddenGroups, depth), key, null, null];
      if (zoomedAt?.x >= 0) zoomedAt = { x: -1 };
      if (selected?.x !== undefined) selected = structure.ring[selected.node] >= 0 ? taxon(selected.node, selected.clade) : null;
    }
    const radii = ringRadii(allRanks, structure.rings);
    draw(canvas, allRanks, radii, structure);
    listRanks(allRanks);
    // (the tree may have moved under the pointer)
    pointAt();
  });
};
const settingsColumn = document.getElementById("settings");
const viewInfo = document.getElementById("view-info"), wfoInfo = document.getElementById("wfo-info");
// the line of context under the circle (see draw): WFO's accepted taxa and
// their ranks; its synonyms and unchecked names, the names by status adding
// up to all it lists; then, set apart, the release and its DOI, linked
const [release, doi] = data.inf.source.split(/,\s*/);
setText(wfoInfo, [
  [
    `${num(data.inf.names.accepted)} accepted taxa`,
    `${presentRanks(data).length} ranks`,
    `${num(data.inf.names.synonym)} synonyms`,
    `${num(data.inf.names.unchecked)} unchecked`,
  ].join(" · "),
  release,
].join(" — ") + (doi ? " · " : ""));
// (the DOI linking to its record)
if (doi) wfoInfo.append(setText(Object.assign(document.createElement("a"),
  { href: `https://doi.org/${doi.replace(/^doi:/i, "")}`, target: "_blank", rel: "noopener" }), doi));
// The settings' panels; a change ticks their checkboxes again (coloring by
// major group colors their names, and a control can depend on a setting in
// another panel), then redraws.
// (the biomes' and continents' legends: each, then grey for the clades
// without one)
const legend = (kind, unknown) => [...data.inf[kind].map((name) => [name, TRAIT_COLORS[kind][name] ?? OTHER_GREY]),
  ["mixed", OTHER_GREY], [unknown, OTHER_GREY]];
const lists = { groups: data.inf.groups, colors: { groups: groupColors },
  biomes: legend("biomes", "no biome known"), continents: legend("continents", "no range known"), dates: Object.fromEntries(Object.keys(DATES).map((kind) => [kind, dateScale(kind)])) };
showTheme();
const refreshControls = buildControls(settingsColumn, CONTROLS, () => { showTheme(); update(); }, lists);

// The ranks' list, in its panel among the settings (see CONTROLS): one row
// per rank present, each ending with the rank's taxa in the tree, as the
// filters leave it, whatever the zoom ("–": a hidden rank, none; ranks are
// hidden by the settings, the root's when its lines from the centre are).
// Pointing at a rank shown and clicking it are as for a taxon in the tree
// (see pointAt).
const rankList = document.getElementById("ranks");
const rankRows = new Map(presentRanks(data).map((rank) => {
  const row = Object.assign(document.createElement("li"), { className: rank.main ? "main" : "" });
  const count = Object.assign(document.createElement("span"), { className: "num" });
  row.dataset.rank = rank.name;
  row.append(Object.assign(document.createElement("span"), { className: "name", textContent: rank.name }), count);
  rankList.append(row);
  return [rank.name, { row, count }];
}));
function listRanks(allRanks) {
  for (const rank of allRanks) {
    const { row, count } = rankRows.get(rank.name);
    const text = rank.index === undefined ? "–" : num(structure.atRank[rank.index].length);
    row.classList.toggle("hidden", rank.hidden);
    row.classList.toggle("selected", rank.name === selected?.rank);
    if (count.textContent !== text) count.textContent = text;
  }
}
update();
window.addEventListener("resize", update);

// Two-finger scroll or pinch zooms around the pointer, dragging pans,
// double-click resets; clicking the tree selects what is there (see selectAt);
// pointing at it names what is there (see pointAt). Chrome and Firefox report a pinch as a wheel event with
// ctrlKey set; Safari sends its own gesture events, so while one is under way
// its wheel events are ignored to keep from zooming twice.
// Zooming, or flying (see flyTo), the tree flows again at every FLOW_STEP in
// or out, and all the way out, for the zoom it is at, once its last move
// draws it as it goes (see switched), moving there (see treeMove), its bundles
// splitting into lines or its lines merging into bundles, the taxon under
// the pointer, or flown to, kept in place (a flow kept from deeper, zooming
// out, would draw far more lines than the window shows, each drawn, the
// window holding all of the tree). Once the zoom has stayed put for
// FLOW_DELAY, it flows for that zoom; all the way out from a zoom, it turns
// back upright.
const FLOW_DELAY = 400;   // ms
const FLOW_STEP = 1.1;    // a step in or out, each flowing the whole tree again
let flowTimer;
// what the zoom keeps in place: the screen point zoomed at, { px, py }, or
// the taxon flown to, { x } (-1: a rank); null: none yet
let zoomedAt = null;
const anchorOf = ({ px, py, x }) => (x === undefined ? anchorAt(px, py) : keptAt(x));
// (whether zoom k is a step in or out from the zoom the tree flows for, or
// all the way out, and the last move far enough along, and no step still
// being worked out, see layoutOf)
const stepped = (k) => (Math.max(k / flowZoom, flowZoom / k) > FLOW_STEP || k === 1 && flowZoom > 1) && switched(kept.move) && !kept.job;
// FLOW_DELAY from now, the tree flows for the zoom it is at, unless it does
// already (all the way out from a zoom, turning back upright, as it was at
// first, unless it is)
function settleLater() {
  clearTimeout(flowTimer);
  flowTimer = setTimeout(() => {
    const up = view.k === 1 && zoomedAt.x === undefined;
    if (flowZoom === view.k && (!up || view.rot === 0)) return;
    if (up) upright = true;
    else anchor = anchorOf(zoomedAt);
    [flowZoom, moveNext] = [view.k, true];
    update();
  }, FLOW_DELAY);
}
// The deepest zoom: twice the one where the last taxon gets a line of its
// own, so that every taxon has one with room round it (`deepest`, from the
// last drawing); at least 200×, for a tree small enough to show every tip
// from the start. A view left deeper by a change of settings stays until
// zoomed out.
const maxZoom = () => Math.max(200, deepest);
function zoomAt(px, py, factor) {
  fly = null;
  const k = Math.max(1, Math.min(view.k * factor, Math.max(maxZoom(), view.k)));
  view.x = px - (px - view.x) * (k / view.k);
  view.y = py - (py - view.y) * (k / view.k);
  view.k = k;
  if (k === 1) view.x = view.y = 0;
  zoomedAt = { px, py };
  settleLater();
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
  // (a flight cut short: the tree flows for the zoom it stopped at)
  if (fly) settleLater();
  fly = null;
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
// (the canvas starts at the window's top-left corner)
canvas.addEventListener("click", (e) => {
  if (!dragged) selectAt(e.clientX, e.clientY);
});

// Pointing and selecting, the same for taxa and ranks. Pointing at the tree,
// the line or arc nearest the pointer (see treeAt) stands for its item (not
// while dragging; each drawing looks again, see update, as zooming moves the
// tree under a pointer that stays put); in the ranks' panel, a rank shown;
// in the inspector, a taxon linked (the whole line, for one linked to a
// single taxon), the view left where it is; in the search's results, a
// taxon in the tree. What is pointed at stands out (see drawTree), its row
// underlined in its list, and the search's field, while empty, names it,
// greyed (see showField). Clicking it selects it: it stands out, the field
// holds its name, and the inspector, under the field, tells all of it, its
// IDs linked to their pages; until it is clicked again (in the tree, what
// is drawn for it), or nothing in the tree is, a double-click, Escape or
// the cross beside the field. While something is selected, what else is
// pointed at stands out in its place (the field and the inspector still
// telling what is selected), and clicking it selects it instead; a search's
// result, picked, is selected, never unselected (see pick).
const inspector = document.getElementById("inspector"), inspectorLines = document.getElementById("inspector-lines");
let pointer = null;   // where the pointer is over the canvas, in screen px (null: off it, or dragging)
let shown = null;     // what the inspector shows, as a key: kept while it does not change (null: nothing)
// what is pointed at in a list (the ranks' panel, the inspector, the
// search's results), as `selected`, and its row there (null: none), which
// goes once its row has (emptied, rebuilt or hidden: see pointAt); and the
// row marked as pointed at (null: none)
let elsewhere = null, elsewhereRow = null, marked = null;
// what a click just unselected: nothing is pointed at until something else
// is (null: none)
let quiet = null;
// Pointing at the rows of `list` (those matching `rows`) and clicking them,
// as at the tree, each standing for the thing thingOf(row) makes of it
// (null: none); a click acts on it with `act`, as a click in the tree does.
function pointable(list, rows, thingOf, act = toggle) {
  const thingAt = (e) => {
    const row = e.target.closest?.(rows);
    return [row ? thingOf(row) : null, row];
  };
  list.addEventListener("pointerover", (e) => {
    const [thing, row] = thingAt(e);
    if (same(thing, elsewhere)) return;
    [elsewhere, elsewhereRow] = [thing, thing && row];
    pointAt();
  });
  list.addEventListener("pointerleave", () => {
    if (elsewhere === null) return;
    elsewhere = elsewhereRow = null;
    pointAt();
  });
  list.addEventListener("click", (e) => {
    const [thing] = thingAt(e);
    if (thing === null) return;
    e.preventDefault();
    act(thing);
  });
}
// (a rank hidden is as no rank)
pointable(rankList, "li[data-rank]", (row) => (row.classList.contains("hidden") ? null : { rank: row.dataset.rank }));
// (the inspector's links to a taxon, its lines linked to one, and the
// search's results in the tree carry its row as data-x)
const taxonOf = (row) => taxon(Number(row.dataset.x));
pointable(inspectorLines, "[data-x]", taxonOf);
canvas.addEventListener("pointermove", (e) => {
  pointer = e.buttons ? null : { x: e.clientX, y: e.clientY };
  pointAt();
});
canvas.addEventListener("pointerleave", () => {
  pointer = null;
  pointAt();
});
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") select(null);
});
// Taxon x of the tree, by its line or its arc alike, to select (see
// `selected`), with its node, the taxon kept when the tree is built again
// (see update); with `clade`, as a bundle was clicked, standing for all it
// holds, as the zoom opens it (see drawTree).
function taxon(x, clade = false) {
  return { x, node: x < structure.ring.length ? x : parentNode(structure, x), hit: drawnHit(x), clade };
}
// whether a and b, as `selected`, are the same (both null too): the same
// rank, or the same taxon (two in one bundle are not)
const same = (a, b) => a === b || (a !== null && b !== null
  && (a.rank !== undefined ? a.rank === b.rank : a.x === b.x));
// whether a and b are drawn alike (both null too): the same rank, or taxa
// drawn as the same item (two in one bundle are)
const drawnAlike = (a, b) => a === b || (a !== null && b !== null
  && (a.rank !== undefined ? a.rank === b.rank : a.hit.h === b.hit?.h));
// (the field giving up what is typed for it: see showField)
function select(thing) {
  selected = thing;
  typing = false;
  pointAt();
  update();
}
// (a click on what is selected, or on nothing, unselects it, and it is not
// pointed at until something else is: see `quiet`; on anything else, selects it)
function toggle(thing) {
  if (thing !== null && !same(thing, selected)) return select(thing);
  quiet = selected;
  select(null);
}
// a click at (x, y): select the item there, by its line or its arc; on
// what is drawn for the taxon selected, that taxon
function selectAt(x, y) {
  const hit = treeAt(x, y);
  pointer = { x, y };
  toggle(hit && selected?.hit?.h === hit.h ? selected : hit && taxon(hit.h, hit.bundle === true));
}
function pointAt() {
  if (elsewhereRow && !(elsewhereRow.isConnected && elsewhereRow.checkVisibility())) elsewhere = elsewhereRow = null;
  // (what is drawn for the taxon selected now, as the zoom opens bundles or
  // folds it into one)
  for (const thing of [selected, elsewhere]) if (thing?.x !== undefined) thing.hit = drawnHit(thing.x);
  locate.disabled = selected === null;
  // what is under the pointer, looked for once, which a click acts on
  const under = pointer ? treeAt(pointer.x, pointer.y) : null;
  // what is pointed at, in a list, else in the tree (none while it is what a
  // click just unselected), else what is selected, stands out; the field
  // tells what is selected, else what is pointed at
  let pointed = elsewhere ?? (under && { x: under.h, hit: under, clade: under.bundle === true });
  if (quiet && !drawnAlike(pointed, quiet)) quiet = null;
  if (quiet) pointed = null;
  const now = selected ?? pointed, out = pointed ?? selected;
  canvas.style.cursor = under && !quiet ? "pointer" : "";
  const row = pointed !== null && pointed === elsewhere ? elsewhereRow : null;
  if (row !== marked) {
    marked?.classList.remove("pointed");
    row?.classList.add("pointed");
    marked = row;
  }
  const changed = !drawnAlike(out, focus) || out?.clade !== focus?.clade;
  // (a copy, as the taxon selected changes its hit with the zoom)
  focus = out && { ...out };
  if (changed) update();
  // A rank shown, or a taxon: the one picked in the search (even while in a
  // bundle) or clicked, or pointed at, or for a run, its node (-1: none).
  const rank = now?.rank === undefined ? undefined : shownRank(now.rank);
  const t = structure, n = t.ring.length;
  let x = now?.x ?? -1;
  if (x >= n) x = parentNode(t, x);
  // its name in the field: what is selected held, what is pointed at greyed
  const full = selected !== null, name = rank ? rank.name : x >= 0 ? field(x, 0) : "";
  [held, hint] = full ? [name, ""] : ["", name];
  showField();
  // under it, all of what is selected (a rank's on the tree, its taxa on
  // screen as they were drawn, that count kept up in place as the view
  // changes; a taxon's lineage as the tree has it); nothing while it is only
  // pointed at. Again for another theme, its bars' colors.
  const key = !full || (!rank && x < 0) ? null
    : `${rank ? `${rank.name} ${screenCounts === null}` : x} ${structureOf} ${document.documentElement.dataset.theme}`;
  if (key === shown) {
    if (full && rank && screenCounts) setText(inspectorLines.querySelector(".on-screen"), num(screenCounts[rank.index]));
    return;
  }
  shown = key;
  inspector.hidden = key === null;
  inspectorLines.replaceChildren(...(key === null ? [] : inspectorCells(rank ? rankLines(rank) : taxonLines(x))));
}

// The inspector's cells, from what it says (see taxonLines and rankLines):
// a section's title, across the panel, over a hairline; and each line a
// row across it, on the inspector's grid's columns, its label, then its
// text. A label is its
// text, or [text, row] linked; a line's text is a string, or a list, one
// item per line, each its text or [text, page or row] linked; null, nothing
// (not even the placeholder); or { bar: [share, color] }, a bar that long
// in that color, the share after it. A line's fifth field, when there,
// tells its label is a rank, main or not, shown as in the ranks' panel,
// dots leading from it to the text.
function inspectorCells(list) {
  const el = (tag, className, text) => {
    const e = document.createElement(tag);
    if (className) e.className = className;
    return text === undefined ? e : setText(e, text);
  };
  // (a link to a page, or to a taxon by its row: see pointable)
  const link = (text, href) => {
    if (typeof href !== "number") return setText(Object.assign(document.createElement("a"), { href, target: "_blank", rel: "noopener" }), text);
    const a = setText(Object.assign(document.createElement("a"), { href: "#", className: "pick" }), text);
    a.dataset.x = href;
    return a;
  };
  const bar = ([share, color]) => {
    const value = el("div", "bar"), track = el("div", "track"), fill = el("div");
    fill.style.width = `${Math.max(1, 100 * share)}%`;
    fill.style.background = shownColor(color);
    track.append(fill);
    value.append(track, el("span", "num", `${Math.round(100 * share)}%`));
    return value;
  };
  const cells = [];
  for (const entry of list) {
    if (typeof entry === "string") {
      cells.push(el("div", "section", entry));
      continue;
    }
    let [label, text, className, href, main] = entry;
    let value;
    if (text === null) value = el("div");
    else if (text.bar) value = bar(text.bar);
    // (nothing to say: the placeholder, unlinked)
    else if (!text.length) value = el("div", "none", NONE);
    else if (Array.isArray(text)) {
      value = el("div", `items ${className}`);
      value.append(...text.map((item) => (Array.isArray(item) ? link(...item) : el("div", "", item))));
    } else {
      value = href !== undefined && href !== null ? link(text, href) : el("div", "", text);
      if (className) value.classList.add(className);
    }
    const labelCell = Array.isArray(label) ? el("div", "label") : el("div", "label", label);
    if (Array.isArray(label)) labelCell.append(link(...label));
    const row = el("div", "line");
    row.append(labelCell, value);
    // (a rank, as in the ranks' panel, dots leading from it to the text: see
    // .leader)
    if (main !== undefined) {
      [labelCell, value].forEach((cell) => cell.classList.add("leader"));
      if (main) labelCell.classList.add("main");
    }
    // (a line linked to one taxon, by its label or its text, a largest or a
    // line of the branch, points at it and picks it whole, as a row of the
    // ranks' panel)
    const x = Array.isArray(label) ? label[1] : href;
    if (typeof x === "number") row.dataset.x = x;
    // (a list of more than one, set apart from the others: see .multi)
    if (Array.isArray(text) && text.length > 1) row.classList.add("multi");
    cells.push(row);
  }
  return cells;
}

// Searching the tree, in the panel at the top right: as one types, the taxa
// whose names start with the text, then those with a word that does, then
// those that hold it anywhere, coarser ranks and then larger clades first
// within each (see findTaxa); or, for a whole WFO ID, its taxon. Picking one,
// by a click or Enter (the arrow keys move between them), selects it (see
// pick). A taxon left out of the tree, its rank or major group hidden, is
// listed greyed, not to be picked. The field holds the name of what is
// selected, as of any taxon or rank selected, all of it marked as the field
// is entered, for what is typed to replace it, and back when what is typed
// is given up; empty, it names what is pointed at, greyed. The buttons beside
// it fly to what is selected (see flyTo), and empty the field, unselecting.
// "/" goes to the field; Escape undoes what is typed, else unselects, else
// leaves the field.
const SEARCH_LIMIT = 12;   // taxa listed at most
const searchInput = document.getElementById("search-input"), searchList = document.getElementById("search-results");
const locate = document.getElementById("locate"), clear = document.getElementById("clear");
let lowerNames = null;     // every row's name in lower case, for matching (made at the first search)
let results = [], active = -1;   // the rows listed, and the one Enter picks (-1: none)
// the name of what is selected and of what is pointed at, for the field ("":
// none, see pointAt); whether the field holds what is typed in it instead
let held = "", hint = "", typing = false;
// The field: what is typed in it, else the name held; empty, the name
// pointed at, greyed, else what to type in it.
function showField() {
  if (!typing && searchInput.value !== held) searchInput.value = held;
  searchInput.classList.toggle("held", !typing && held !== "");
  searchInput.classList.toggle("pointing", hint !== "");
  const placeholder = hint || (names ? "Search a name or WFO ID" : "loading names…");
  if (searchInput.placeholder !== placeholder) searchInput.placeholder = placeholder;
  clear.disabled = !searchInput.value && selected === null;
}
// The rows matching `query`, best first, at most SEARCH_LIMIT: none for less
// than two letters, or before the names have loaded.
function findTaxa(query) {
  const q = query.trim().toLowerCase();
  if (!names || q.length < 2) return [];
  if (/^wfo-\d{10}$/.test(q)) {
    const x = names.findIndex((line) => line.split("\t", 2)[1] === q);
    return x >= 0 ? [x] : [];
  }
  lowerNames ??= names.map((line) => line.split("\t", 1)[0].toLowerCase());
  const t = structure, { level, n_species } = data;
  // how well a name matches (lower is better; -1: not at all)
  const score = (name) => (name === q ? 0 : name.startsWith(q) ? 1 : name.includes(" " + q) ? 2 : name.includes(q) ? 3 : -1);
  // a before b: the better match, in the tree, coarser, more species
  const before = (a, b) => a.score - b.score || a.out - b.out || level[a.x] - level[b.x]
    || n_species[b.x] - n_species[a.x] || a.x - b.x;
  // the best so far, in order
  const best = [];
  for (let x = 0; x < lowerNames.length; x++) {
    const s = score(lowerNames[x]);
    if (s < 0) continue;
    const m = { x, score: s, out: t.ring[x] < 0 ? 1 : 0 };
    if (best.length === SEARCH_LIMIT && before(m, best[best.length - 1]) >= 0) continue;
    let i = best.length;
    while (i > 0 && before(m, best[i - 1]) < 0) i--;
    best.splice(i, 0, m);
    if (best.length > SEARCH_LIMIT) best.pop();
  }
  return best.map((m) => m.x);
}
// List `results`, each with its rank, `active` marked; "no taxa found" when
// the text typed finds none; nothing while it is too short, or the field
// holds a name.
function showResults() {
  const items = results.map((x, i) => {
    const out = structure.ring[x] < 0, li = document.createElement("li");
    li.className = out ? "out" : i === active ? "active" : "";
    li.title = out ? "left out of the tree: its rank or major group is hidden" : [field(x, 0), field(x, 2)].filter(Boolean).join(" ");
    li.append(Object.assign(document.createElement("span"), { className: "name", textContent: field(x, 0) }),
      Object.assign(document.createElement("span"), { className: "rank", textContent: data.inf.ranks[data.level[x]] }));
    if (!out) li.dataset.x = x;
    return li;
  });
  if (!items.length && names && typing && searchInput.value.trim().length >= 2) {
    items.push(Object.assign(document.createElement("li"), { className: "empty", textContent: "no taxa found" }));
  }
  searchList.replaceChildren(...items);
  searchList.hidden = !items.length || document.activeElement !== searchInput;
  pointAt();
}
// Pointing at a result in the tree makes it stand out, as an inspector's
// link does; a click picks it (a press keeping the field's focus, and so
// the list).
pointable(searchList, "li[data-x]", taxonOf, pick);
searchList.addEventListener("mousedown", (e) => e.preventDefault());
// the first of `results` in the tree, from `from` on in `step`s, wrapping round (-1: none)
function nextResult(from, step) {
  for (let k = 0; k < results.length; k++) {
    const i = (((from + step * k) % results.length) + results.length) % results.length;
    if (structure.ring[results[i]] >= 0) return i;
  }
  return -1;
}
function searchAgain() {
  results = typing ? findTaxa(searchInput.value) : [];
  active = nextResult(0, 1);
  showResults();
}
searchInput.addEventListener("input", () => {
  typing = true;
  showField();
  searchAgain();
});
// (entered by a press, the field is marked once it is let go: the press
// places the caret, unless it dragged over some of the name)
let entering = false;
searchInput.addEventListener("mousedown", () => (entering = document.activeElement !== searchInput));
searchInput.addEventListener("click", () => {
  if (entering && !typing && searchInput.selectionStart === searchInput.selectionEnd) searchInput.select();
  entering = false;
});
searchInput.addEventListener("focus", () => {
  if (!typing) searchInput.select();
  searchAgain();
});
searchInput.addEventListener("blur", () => {
  searchList.hidden = true;
  pointAt();
  if (typing && selected !== null) {
    typing = false;
    showField();
  }
});
searchInput.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    // (the list goes down from the field, the best nearest it)
    const step = e.key === "ArrowDown" ? 1 : -1;
    active = nextResult(active < 0 ? 0 : active + step, step);
    showResults();
  } else if (e.key === "Enter" && active >= 0) pick(taxon(results[active]));
  else if (e.key === "Escape") {
    // (not to unselect as well, as Escape does elsewhere, nor to empty the
    // field, as it does in a search field)
    e.stopPropagation();
    e.preventDefault();
    if (searchInput.value !== held) {
      typing = false;
      showField();
      searchAgain();
    } else if (selected !== null) select(null);
    else searchInput.blur();
  }
});
clear.addEventListener("click", () => {
  select(null);
  searchInput.focus();
});
window.addEventListener("keydown", (e) => {
  if (e.key === "/" && document.activeElement !== searchInput && !searchInput.disabled) {
    e.preventDefault();
    searchInput.focus();
  }
});
// Pick a taxon in the search (only those in the tree are offered: see
// showResults and nextResult): select it, standing out as what is drawn for
// it (see drawnHit), wherever the view is; as the zoom changes, what is
// drawn for it then (see pointAt).
function pick(thing) {
  searchInput.blur();
  select(thing);
}
// The item drawn for item x at the zoom the tree flows for, as a hit (see
// treeAt): its own line, once the items it is in are open, or the bundle's
// that holds it, the first of them not open; a run open, which has no line,
// its node's.
function drawnHit(x) {
  const t = structure;
  if (kept.structure !== t) return { h: x, bundle: false };
  const { openAt, p } = kept, h = drawnIn(openAt, p, x);
  return { h, bundle: openAt[h] >= p && bundled(t, h) };
}
// (the item drawn for x with the first p items open: the first of x and
// the items it is in, from the root, always open, not open; the open being
// the first of the order, the items they are in open too, those up from x
// while not open)
function drawnIn(openAt, p, x) {
  const t = structure, n = t.ring.length;
  let h = x;
  for (let g = t.outer[x]; g >= 0 && openAt[g] >= p; g = t.outer[g]) h = g;
  while (h >= n && openAt[h] < p) h = t.outer[h];
  return h;
}
// (to the taxon picked, not the bundle drawn for it, or the rank; a flow
// asked for and not drawn yet, with its turn, drawn first, the frame
// after it: else flyTo, flowing for its boxes, would leave the turn out)
locate.addEventListener("click", function go() {
  if (moveNext) requestAnimationFrame(go);
  else if (selected !== null) flyTo(selected);
});
// Fly to what is selected: a taxon, its branch from the root out to it, or a
// rank, all of its taxa. Over FLY_TIME, slow at both ends, the zoom goes in
// ratio from where it is to as far as that fits the frame (see flyFrame),
// at least 1×, the tree flowing for that zoom, and the box round what is
// drawn for it (see pathBox and rankBox) glides to the
// middle of the frame (all the way out, the tree stays in the middle of the
// window; see flyPlace): x's point, on its line or the bundle's that holds
// it as the zoom opens them, or the tree's centre, for a rank. The tree
// flows again as it flies, as zooming (see stepped), and FLOW_DELAY after it
// lands, for the zoom it landed at, moving there each time (see treeMove),
// x turned to stay where it is (see keptAt). Zooming, panning or a
// double-click stops it.
const FLY_TIME = 900;     // ms
const FLY_MARGIN = 0.12;  // × the frame's smaller side, left round what is flown to on every side
// the flight under way, { x (-1: a rank), k0: the zoom it starts from, k1:
// the one it ends at, off: where x's point (the centre, for a rank) lands
// from the middle of the window, start: its time, s0: that point's screen
// point at its first frame } (null: none)
let fly = null;
// The frame flown into: the window between the columns of panels, less
// FLY_MARGIN; its middle and size, in screen px.
function flyFrame() {
  const left = settingsColumn.getBoundingClientRect().right;
  const right = document.getElementById("lookup").getBoundingClientRect().left;
  const h = canvas.clientHeight, m = FLY_MARGIN * Math.min(right - left, h);
  return { fx: (left + right) / 2, fy: h / 2, fw: Math.max(1, right - left - 2 * m), fh: Math.max(1, h - 2 * m) };
}
function flyTo(thing) {
  const t = structure, w = canvas.clientWidth, h = canvas.clientHeight, R = circleRadius(w, h);
  const radii = ringRadii(presentRanks(data), t.rings);
  const layout = layoutOf(t, radii, R), room = screenRoom(R);
  const { fx, fy, fw, fh } = flyFrame();
  const x = thing.rank === undefined ? thing.x : -1;
  // (the furthest zoom box b fits the frame at, at least 1×)
  const fit =(b) => Math.min(maxZoom(), Math.max(1, Math.min(fw / ((b.x1 - b.x0) * R), fh / ((b.y1 - b.y0) * R))));
  let boxAt;
  if (x >= 0) {
    // (x's angle on screen, the same all the way, see flyPlace and anchorTurn)
    boxAt = pathBox(layout, x, drawnAngleOf(x) + view.rot, radii, thing.clade);
  } else {
    const rank = shownRank(thing.rank);
    if (!rank) return;
    boxAt = rankBox(layout, rank.index, radii);
  }
  // the box at zoom k, as the tree flows for it, and the furthest zoom it fits at
  const boxOf = (k) => boxAt(openCount(layout, room, k)), fits = (k) => fit(boxOf(k)) >= k;
  let k1 = 1, far = maxZoom();
  if (fits(far)) k1 = far;
  // (in ratio, to within 5%)
  else {
    while (far / k1 > 1.05) {
      const k = Math.sqrt(k1 * far);
      if (fits(k)) k1 = k;
      else far = k;
    }
  }
  const b = boxOf(k1);
  clearTimeout(flowTimer);
  [anchor, upright, moveNext, zoomedAt] = [null, false, false, { x }];
  fly = { x, k0: view.k, k1, start: performance.now(), s0: null,
    off: [fx - w / 2 - ((b.x0 + b.x1) / 2) * k1 * R, fy - h / 2 - ((b.y0 + b.y1) / 2) * k1 * R] };
  update();
}
// A box, in R at 1×, round points of the tree added to it (see boxAdd).
const newBox = () => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
function boxAdd(b, X, Y) {
  if (X < b.x0) b.x0 = X;
  if (X > b.x1) b.x1 = X;
  if (Y < b.y0) b.y0 = Y;
  if (Y > b.y1) b.y1 = Y;
}
// (and the arc at radius r from angle a to b, its furthest out up, right,
// down or left, those it takes in)
function boxArc(b, r, a, c, ox, oy) {
  const [lo, hi] = a < c ? [a, c] : [c, a];
  boxAdd(b, r * Math.sin(lo) - ox, -r * Math.cos(lo) - oy);
  boxAdd(b, r * Math.sin(hi) - ox, -r * Math.cos(hi) - oy);
  for (let q = Math.ceil(lo / (TURN / 4)) * (TURN / 4); q < hi; q += TURN / 4) boxAdd(b, r * Math.sin(q) - ox, -r * Math.cos(q) - oy);
}
// The box round the branch from the root out to item x on screen with the
// first p items open (see treeFlow), from x's point on its ring (a run's,
// where its lines start), at angle A (see flyTo): each item open on the way,
// its line in from the ring it starts from and the arc from it to the next,
// and the line drawn for x (its own, or its bundle's) out to x's ring: as
// drawn, from no further in than the inner ring (see innerRing); with
// `clade` (a bundle selected), its sector too, out to its deepest ring, or,
// still in a bundle, its line out there. Each flow worked out once (see
// flowAt).
function pathBox(layout, x, A, radii, clade = false) {
  const t = structure, { openAt } = layout, inner = innerRing();
  const boxes = new Map(), rx = radii[pointRing(t, x)];
  return (p) => {
    if (boxes.has(p)) return boxes.get(p);
    const flow = flowAt(layout, p), drawn = { openAt, p, flow };
    const d = drawnIn(openAt, p, x), turn = A - drawnAngle(drawn, d);
    const ox = rx * Math.sin(A), oy = -rx * Math.cos(A), b = newBox();
    // (a line, from radius r0 to r1 at angle a; one drawn from a ring starts
    // no further in than the inner one)
    const radial = (r0, r1, a) => { for (const r of [r0, r1]) boxAdd(b, r * Math.sin(a) - ox, -r * Math.cos(a) - oy); };
    const start = (ring) => radii[Math.max(ring, inner)];
    for (const [g, a, next] of lineagePath(t, drawn, d, inner)) {
      const r = radii[t.ring[g]];
      radial(start(t.from[g]), r, a + turn);
      boxArc(b, r, a + turn, next + turn, ox, oy);
    }
    radial(start(t.from[d]), rx, A);
    if (clade) {
      const r1 = radii[t.maxRing[x]];
      if (d === x || openAt[x] < p) for (const r of [rx, r1]) boxArc(b, r, flow.a0[x] + turn, flow.a1[x] + turn, ox, oy);
      else radial(rx, r1, A);
    }
    // (a point alone, x's line hidden: from the centre)
    if (b.x1 - b.x0 < 1e-9 && b.y1 - b.y0 < 1e-9) boxAdd(b, -ox, -oy);
    boxes.set(p, b);
    return b;
  };
}
// The box round rank r's taxa on screen (r: its place among the ranks
// shown) with the first p items open (see treeFlow), from the tree's centre:
// the line drawn for each, its own or its bundle's (see drawnIn), from the
// ring it starts from (no further in than the inner one, see innerRing) to
// its own, and over its children the arc of one open. The taxa drawn as one
// line, in a row, taken in at once: on a line, the box goes round its ends,
// the furthest in and out (those inside an item closed all drawn as it, the
// items in one closed being closed too: see treeOrder). Each flow worked
// out once (see flowAt).
function rankBox(layout, r, radii) {
  const t = structure, { openAt } = layout, inner = innerRing();
  const boxes = new Map();
  return (p) => {
    if (boxes.has(p)) return boxes.get(p);
    const flow = flowAt(layout, p);
    const drawn = { openAt, p, flow }, b = newBox(), turn = view.rot;
    // the line drawn for the taxa in a row (-1: none yet), its angle,
    // whether a taxon is inside it if closed (null: open), and how far in and
    // out they reach
    let h = -1, a = 0, inside = null, r0 = Infinity, r1 = -Infinity;
    const line = () => {
      if (h < 0) return;
      boxAdd(b, r0 * Math.sin(a), -r0 * Math.cos(a));
      boxAdd(b, r1 * Math.sin(a), -r1 * Math.cos(a));
    };
    for (const i of t.atRank[r]) {
      const g = inside?.(i) ? h : drawnIn(openAt, p, i);
      if (g !== h) {
        line();
        [h, a, r0, r1] = [g, drawnAngle(drawn, g) + turn, Infinity, -Infinity];
        inside = openAt[g] >= p ? insideOf(t, g) : null;
      }
      r0 = Math.min(r0, radii[Math.max(t.from[i], inner)]);
      r1 = Math.max(r1, radii[t.ring[i]]);
      // (a node's own edges are its line: its halves' first and last, see treeFlow)
      if (g === i && openAt[i] < p) {
        const lo = t.lo[i], hi = t.hi[i] >= 0 ? t.hi[i] : lo;
        const first = openAt[lo] < p ? flow.edge0[lo] : flow.mid[lo], last = openAt[hi] < p ? flow.edge1[hi] : flow.mid[hi];
        boxArc(b, radii[t.ring[i]], first + turn, last + turn, 0, 0);
      }
    }
    line();
    boxes.set(p, b);
    return b;
  };
}
// The flight's progress at this frame, 0 to 1, its zoom set for it (the
// last, exactly, as rounding could leave 1× a hair off).
function flyZoom() {
  const e = Math.min(1, (performance.now() - fly.start) / FLY_TIME);
  view.k = e === 1 ? fly.k1 : fly.k0 * (fly.k1 / fly.k0) ** ease(e);
  return e;
}
// Once the tree has flowed for the frame (see layoutOf), pan the view to
// put the flight's item where it is on its way at progress e, for
// what is flown to to land in the middle of the frame (see flyTo): its point
// on its ring (a run's, where its line starts), on its line or on the
// bundle's that holds it (see drawnHit), as the zoom opens them; the tree's
// centre, for a rank.
function flyPlace(radii, R, cx, cy, e) {
  const t = structure, { x } = fly;
  const a = x < 0 ? 0 : drawnAngleOf(x) + view.rot;
  const r = x < 0 ? 0 : view.k * radii[pointRing(t, x)] * R;
  // its screen point, the pan aside
  const px = view.k * cx + r * Math.sin(a), py = view.k * cy - r * Math.cos(a);
  fly.s0 ??= [px + view.x, py + view.y];
  // (at 1× there is no pan)
  const [ex, ey] = fly.k1 === 1 ? [px, py] : [cx + fly.off[0], cy + fly.off[1]], f = ease(e);
  view.x = fly.s0[0] + (ex - fly.s0[0]) * f - px;
  view.y = fly.s0[1] + (ey - fly.s0[1]) * f - py;
}

const NONE = "–";   // the inspector's text where there is nothing to say
// (of the line drawn for taxon x, as the tree flows: see drawnHit)
const drawnAngleOf = (x) => drawnAngle(kept, drawnHit(x).h);
// (what keeps taxon x where it is as the tree flows again, see anchorTurn;
// none for a rank, -1, its taxa round the centre, the tree turning none)
const keptAt = (x) => (x < 0 ? null : { x, a: drawnAngleOf(x) });

// The line or arc of the last drawing (see drawTree) nearest (x, y), in
// screen px, if within HOVER_REACH of it or half a line gap, whichever is
// further: the line gap keeps lines that far apart; as a hit, { h: its
// item, bundle: whether a bundle's line } (as drawnHit's; null: none; never
// the root, which has neither).
function treeAt(x, y) {
  if (!treeHits) return null;
  const { lines, arcs } = treeHits;
  let best = null, least = Math.max(HOVER_REACH, settings.lineGap / 2);
  // (the lines' distances compared squared)
  let least2 = least * least;
  for (let j = 0; j < lines.length; j += 6) {
    const x0 = lines[j + 2], y0 = lines[j + 3], dx = lines[j + 4] - x0, dy = lines[j + 5] - y0, length2 = dx * dx + dy * dy;
    // the nearest point of the line, f of the way along it
    const f = length2 > 0 ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / length2)) : 0;
    const ex = x - x0 - f * dx, ey = y - y0 - f * dy, d2 = ex * ex + ey * ey;
    if (d2 < least2) {
      best = { h: lines[j], bundle: lines[j + 1] === 1 };
      least2 = d2;
    }
  }
  least = Math.min(least, Math.sqrt(least2));
  // an arc only beside it, at its angles: from the centre, the angle as the
  // layout's (clockwise from the top)
  const ax = x - treeHits.X, ay = y - treeHits.Y, r = Math.hypot(ax, ay), a = Math.atan2(ax, -ay);
  for (let j = 0; j < arcs.length; j += 4) {
    const d = Math.abs(r - arcs[j + 1]);
    if (d < least && turnFrom(a, arcs[j + 2]) <= arcs[j + 3] - arcs[j + 2]) {
      best = { h: arcs[j], bundle: false };
      least = d;
    }
  }
  return best;
}

// What the inspector says of taxon h (see inspectorCells), its name in the
// search's field (see pointAt): its rank, its name's status, the synonyms
// WFO gives it; then its name's citation, as WFO's pages give it: its
// authorship, its IPNI ID, linked, and where it was published, the
// longest, last (its basionym left out, so rarely known). Under its own title, WFO's record of
// it: who curates it, and the page WFO refers to, the curator's own (Kew's
// Plants of the World Online for Kew's checklist and most others, or a
// checklist's site); its WFO ID, linked; when WFO added and last changed
// it. Under its own title, its branch, a line per rank, indented as in the
// ranks' panel, then the shown taxa it is in, from the centre out, each
// linked, then it, then its clade's taxa at each shown rank going out. Its biomes, and its
// continents, each under its own title, a line each (see traitLines). Every
// line always, its text empty where there is nothing to say (see NONE);
// without the names yet (see `names`), only what the binary has.
function taxonLines(h) {
  const t = structure, n = t.ring.length, { inf, level, n_synonyms, status, source } = data;
  const lines = [];
  const id = field(h, 1), ipni = field(h, 5), page = field(h, 6);
  lines.push(["rank", inf.ranks[level[h]], ""]);
  lines.push(["status", inf.statuses[status[h]] ?? "", ""]);
  lines.push(["synonyms", n_synonyms[h] ? num(n_synonyms[h]) : "", ""]);
  lines.push(["authorship", field(h, 2), ""]);
  lines.push(["IPNI", ipni, "", `https://www.ipni.org/n/${ipni}`]);
  lines.push(["published", field(h, 3), "published"]);
  lines.push("Record");
  lines.push(["curator", inf.sources[source[h]] ?? "", ""]);
  // (its page by site, the ID or address it goes by: POWO's by the IPNI ID,
  // a checklist's by its address)
  if (page === "*" && ipni) lines.push(["POWO", ipni, "", `https://powo.science.kew.org/taxon/urn:lsid:ipni.org:names:${ipni}`]);
  else if (/^https?:\/\//.test(page)) {
    const { hostname, pathname, search } = new URL(page), site = hostname.replace(/^www\./, "");
    if (site === "powo.science.kew.org") lines.push(["POWO", pathname.split(":").pop(), "", page]);
    else lines.push(["page", `${site}${pathname}${search}`, "", page]);
  } else lines.push(["POWO", "", ""]);
  lines.push(["WFO", id, "", `https://www.worldfloraonline.org/taxon/${id}`]);
  lines.push(["added", data.created[h] ? dayText(data.created[h]) : "", ""]);
  lines.push(["changed", data.modified[h] ? dayText(data.modified[h]) : "", ""]);
  lines.push("Branch");
  // its branch, by rank: the shown taxa it is in,
  // from the centre out, then it, then going out, how many taxa its clade
  // holds at each shown rank
  const branch = [];
  for (let g = t.outer[h]; g >= 0; g = t.outer[g]) if (g < n && field(g, 0)) branch.push([inf.ranks[level[g]], field(g, 0), "", g]);
  branch.reverse().push([inf.ranks[level[h]], field(h, 0) || NONE, "self", null]);
  const atLevel = new Uint32Array(inf.ranks.length + 1);
  for (let x = h + 1; x < t.end[h]; x++) if (t.ring[x] >= 0) atLevel[level[x]]++;
  atLevel.forEach((count, l) => count && branch.push([inf.ranks[l] ?? "unranked", num(count), "", null]));
  // (indented as in the ranks' panel: the main ranks flush, the others in)
  lines.push(...branch.map((line) => [...line, MAIN_RANKS.includes(line[0])]));
  lines.push("Biome", ...traitLines("biomes", h));
  lines.push("Continents", ...traitLines("continents", h));
  return lines;
}

// What the inspector says of a rank shown (see presentRanks), as of a taxon
// (see taxonLines; its name in the search's field): its taxa in the tree, in
// WFO and on screen (see onScreen); their children shown, the median and the
// most, whose, linked; when WFO added and last changed them: the first and
// last known, and the median. Then under their own titles, a line each,
// their major groups, most first, each with a bar of its share in its
// color, those under 1% only counted; and the largest, by species, the
// first RANK_LARGEST, each a line that selects it (see pointable), with its
// species.
// Worked out once per rank and tree, but the taxa on screen.
const RANK_LARGEST = 5;
const rankStats = new WeakMap();   // tree → its ranks' (by place among its ranks)
function rankLines(rank) {
  const t = structure, k = rank.index, taxa = t.atRank[k], { inf } = data;
  if (!rankStats.has(t)) rankStats.set(t, new Map());
  let stats = rankStats.get(t).get(k);
  if (!stats) {
    const groups = new Uint32Array(Math.max(inf.groups.length, inf.no_group) + 1);
    const kids = new Uint32Array(taxa.length);
    let most = -1, largest = [];
    taxa.forEach((x, i) => {
      groups[t.group[x]]++;
      kids[i] = t.first[x + 1] - t.first[x];
      if (most < 0 || kids[i] > kids[most]) most = i;
      // (the largest kept in order, species most first)
      const { n_species } = data;
      if (largest.length < RANK_LARGEST || n_species[x] > n_species[largest[largest.length - 1]]) {
        largest.push(x);
        largest.sort((a, b) => n_species[b] - n_species[a] || a - b);
        largest = largest.slice(0, RANK_LARGEST);
      }
    });
    // each kind's dates known, sorted
    const dates = Object.fromEntries(Object.entries(DATES).map(([kind, { column }]) => {
      const known = new Uint16Array(taxa.length);
      let count = 0;
      for (const x of taxa) if (data[column][x]) known[count++] = data[column][x];
      return [kind, known.subarray(0, count).sort()];
    }));
    const mostKids = most < 0 ? 0 : kids[most];
    stats = { groups, median: kids.sort()[Math.floor(taxa.length / 2)] ?? 0, mostKids, mostOf: most < 0 ? -1 : taxa[most], largest, dates };
    rankStats.get(t).set(k, stats);
  }
  const { groups, median, mostKids, mostOf, largest, dates } = stats;
  const lines = [];
  lines.push(["in the tree", num(taxa.length), ""]);
  lines.push(["in WFO", num(rank.count), ""]);
  lines.push(["on screen", screenCounts ? num(screenCounts[k]) : "", "on-screen"]);
  lines.push(["children", mostKids ? [`median ${num(median)}`, [`most ${num(mostKids)}, ${field(mostOf, 0)}`, mostOf]] : [], ""]);
  for (const kind of ["added", "changed"]) {
    const known = dates[kind];
    lines.push([kind, known.length ? [`${dayText(known[0])} – ${dayText(known[known.length - 1])}`, `median ${dayText(known[known.length >> 1])}`] : [], ""]);
  }
  // (the groups as they color the tree, those under 1% folded into one note)
  lines.push("Groups");
  const order = [...groups.keys()].filter((g) => groups[g] > 0).sort((a, b) => groups[b] - groups[a]);
  const shares = order.filter((g) => groups[g] / taxa.length >= 0.01);
  for (const g of shares) lines.push([g === inf.no_group ? "no group" : inf.groups[g], { bar: [groups[g] / taxa.length, groupColors[g] ?? OTHER_GREY] }]);
  if (order.length > shares.length) lines.push(["", `${order.length - shares.length} more, under 1% each`, "note"]);
  lines.push("Largest");
  const big = largest.filter((x) => data.n_species[x] > 1);
  for (const x of big) lines.push([[field(x, 0) || NONE, x], `${num(data.n_species[x])} species`, ""]);
  if (!big.length) lines.push(["", "", ""]);
  return lines;
}

// The values of TRAITS[kind] of item h's species (see speciesTallies), most
// first, as the inspector's lines (see inspectorCells), each its name and a
// bar of its share of the species with any, in its color; the first
// TRAIT_TOP, the others only counted, in a note: "wet tropical" 72%,
// "temperate" 20%, "dry tropical" 5%, "2 more biomes" (with a mask, a
// species counted in each of its own, the shares may add up to more than
// 100%). A single species, its own, each only its name; a taxon below one,
// its species'; none, the placeholder.
const TRAIT_TOP = 3;
function traitLines(kind, h) {
  const { inf } = data, K = inf[kind].length, t = structure, n = t.ring.length, { mask, column } = TRAITS[kind];
  const { counts, total } = speciesTallies(data, kind), tally = new Uint32Array(K);
  let all = 0;
  const add = (x) => {
    for (let k = 0; k < K; k++) tally[k] += counts[x * K + k];
    all += total[x];
  };
  if (h < n) add(h);
  else for (let k = t.runFirst[h - n]; k < t.runEnd[h - n]; k++) add(t.kids[k]);
  if (all === 0) {
    // (the runs' children are siblings, under one species)
    const own = data[column][h < n ? h : t.kids[t.runFirst[h - n]]];
    for (let k = 0; k < K; k++) if (mask ? (own >> k) & 1 : own === k) tally[k] = 1;
  }
  const order = [...tally.keys()].filter((k) => tally[k] > 0).sort((a, b) => tally[b] - tally[a]);
  if (!order.length) return [["", "", ""]];
  if (all <= 1) return order.map((k) => [inf[kind][k], null]);
  const listed = order.slice(0, TRAIT_TOP), more = order.length - listed.length;
  const lines = listed.map((k) => [inf[kind][k], { bar: [tally[k] / all, TRAIT_COLORS[kind][inf[kind][k]] ?? OTHER_GREY] }]);
  if (more) lines.push(["", `${more} more ${more > 1 ? kind : kind.slice(0, -1)}`, "note"]);
  return lines;
}

// Field i of node x's line in web_txt.txt.gz (see web_export.py): 0 its
// name, 1 its WFO ID, 2 its authorship, 3 where it was published, 4 its
// basionym, 5 its IPNI ID (less its prefix), 6 a page about it elsewhere
// (* for POWO's for its IPNI ID); "" until the names have loaded, or if
// none. The last line asked for is kept split.
let fieldsOf = { x: -1, fields: [] };
function field(x, i) {
  if (!names) return "";
  if (fieldsOf.x !== x) fieldsOf = { x, fields: names[x]?.split("\t") ?? [] };
  return fieldsOf.fields[i] ?? "";
}

canvas.addEventListener("dblclick", () => {
  selected = fly = null;
  clearTimeout(flowTimer);
  [view.k, view.x, view.y, view.rot, flowZoom, anchor, upright] = [1, 0, 0, 0, 1, null, false];
  update();
});
