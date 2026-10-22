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
// in (see treeOrder and treeFlow); zooming magnifies the tree, and once it
// stops for a moment the tree flows again for the new zoom, the taxon under
// the pointer kept in place (see zoomAt). Gaps keep the major groups apart (see
// treeLayout). Most parameters in `settings`
// can be changed from the settings' panels on the left (which ranks are
// hidden, only in web/settings.json); each change redraws the page.
// Taxa and ranks alike, pointing at one makes it stand out and names it,
// clicking it selects it, standing out until something else is pointed at,
// and tells all of it (see pointAt): a line or arc, its taxon's (or
// bundle's) lineage from the centre, and at an arc, the arc and its
// children's lines leaving it; a rank in the ranks' panel, its taxa's lines;
// either, the rings they are on.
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

import { TURN, below, ease, num, setText, turnFrom } from "./util.js";
import { CONTROLS, DATES, TRAITS, dateShown, loadSettings, settings, traitShown } from "./settings.js";
import { data, loadData, loadNames, names } from "./data.js";
import { GROUP_PALETTE, OTHER_GREY, TRAIT_COLORS, dateScale, shown as shownColor, showTheme, theme } from "./colors.js";
import { MOVE_TIME, innerRing, lineagePath, addArc, bundled, drawTree, drawnAngle, flowAt, ladderOrder, newFlow, onScreen, openCount, parentNode, pointRing, presentRanks, rankRings, ringRadii, ringsOf, screenRoom, shownRank, speciesTallies, treeBranches, treeDates, treeFlow, treeMove, treeOrder, treeRoom, treeStructure, treeTraits, view, viewWindow } from "./tree.js";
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
// when the zoom has stayed put (`moveNext`, see zoomAt), with the flow it
// had kept (`prev`) for the tree to move from it (`move`, see treeMove). Returns them, with `deepest`, twice the zoom where every
// item is open.
let kept = {};
function layoutOf(structure, radii, R) {
  if (kept.structure !== structure) kept = { structure, ...treeOrder(structure), p: -1, flow: newFlow(structure) };
  const key = radii.join();
  if (kept.radii !== key) [kept.radii, kept.room, kept.p] = [key, treeRoom(structure, kept.order, radii), -1];
  const room = screenRoom(R);
  const p = openCount(kept, room, flowZoom);
  const again = p !== kept.p || kept.share !== settings.gapShare;
  if (moveNext && kept.p >= 0 && kept.share === settings.gapShare) {
    // (the flow it had: its arrays swapped with prev's when it flows again,
    // which writes all it reads; as many open, only the view's turn moves
    // it, copied)
    kept.prev ??= newFlow(structure, ["a0", "a1", "mid", "line"]);
    for (const key of ["a0", "a1", "mid", "line"]) {
      if (again) [kept.prev[key], kept.flow[key]] = [kept.flow[key], kept.prev[key]];
      else kept.prev[key].set(kept.flow[key]);
    }
    kept.move = { pOld: kept.p, pNew: p, shift: 0, start: performance.now() };
  } else if (again) kept.move = null;
  if (again) {
    treeFlow(structure, kept, p, kept.flow);
    [kept.p, kept.share] = [p, settings.gapShare];
  }
  moveNext = false;
  kept.deepest = (2 * kept.room.need[kept.order.length]) / room;
  return kept;
}

// The item drawn under the screen point (px, py) and the items it is in, from
// the root, each with its sector now: what zooming keeps in place (see
// anchorTurn). Going down from the root, the half the point's angle is in
// (or nearest, between them).
function anchorAt(px, py) {
  const t = structure;
  if (!t || kept.structure !== t) return null;
  const { openAt, p, flow: { a0, a1 } } = kept;
  const X = view.k * (canvas.clientWidth / 2) + view.x, Y = view.k * (canvas.clientHeight / 2) + view.y;
  const a = turnFrom(Math.atan2(px - X, Y - py) - view.rot, 0), chain = [];
  for (let h = 0; ; ) {
    chain.push([h, a0[h], a1[h]]);
    if (openAt[h] >= p) break;
    const lo = t.lo[h], hi = t.hi[h];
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
// drawnHit), arc: whether by its arc } (null: none); and the rank pointed at
// in the ranks' panel, by name (null: none).
let selected = null, focus = null, hoveredRank = null;

// allRanks: every rank present; radii: the tree's rings' (see ringRadii); the tree's `layout` (see
// layoutOf).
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
  // the tree at this zoom (see layoutOf), turned to keep what was under the
  // pointer there (see zoomAt), or panned to put what it flies to on its way
  // (see flyTo), drawn again next frame until there
  const flying = fly ? flyZoom() : null;
  const layout = layoutOf(structure, radii, R);
  if (flying !== null) {
    flyPlace(layout, radii, R, cx, cy, flying);
    if (flying < 1) update();
  }
  if (anchor || upright) {
    const turn = anchor ? anchorTurn(anchor) : -(turnFrom(view.rot + Math.PI, 0) - Math.PI);
    view.rot = upright ? 0 : view.rot + turn;
    if (layout.move) layout.move.shift = -turn;
  }
  [anchor, upright] = [null, false];
  // landed: FLOW_DELAY later, as after a zoom, the tree flows for the
  // flight's zoom, moving there, the item flown to kept in place (see flyTo)
  if (flying >= 1) {
    const { x } = fly;
    fly = null;
    clearTimeout(flowTimer);
    flowTimer = setTimeout(() => {
      // (a rank's taxa round the centre, the tree turning none)
      anchor = x < 0 ? null : { x, a: drawnAngleOf(x) };
      [flowZoom, moveNext] = [view.k, true];
      update();
    }, FLOW_DELAY);
  }
  // the tree as drawn: as it flows, or part of the way there while it moves
  // (see treeMove), drawn again next frame
  let drawn = layout;
  if (layout.move) {
    const e = (performance.now() - layout.move.start) / MOVE_TIME;
    if (e >= 1) layout.move = null;
    else {
      layout.blend ??= { ...newFlow(structure, ["from", "to", "a0", "a1", "mid", "line"]),
        done: new Uint32Array(structure.lo.length), frame: 0 };
      drawn = treeMove(structure, layout, ease(e), layout.blend);
      update();
    }
  }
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
  const marked = near?.on ?? ringsOf(structure, item?.h ?? null, drawn, focus?.arc || clade !== null ? branches?.lines : null, clade);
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

  // each item's color: its major group's (black above the groups), or its
  // biome's or continent's when that holds settings.majority of its species
  // (light grey: none does; grey: no species of known biome or range), or its
  // date added or changed, or year published, on its ramp by its step among
  // the taxa's (see dateScale; grey: unknown)
  let colorOf = null;
  if (settings.colors === "groups") {
    colorOf = (h) => groupColors[structure.group[h]] ?? theme.ink;
  } else if (traitShown()) {
    const kind = settings.colors, colors = data.inf[kind].map((name) => TRAIT_COLORS[kind][name] ?? OTHER_GREY);
    const { top, share } = treeTraits(structure, kind);
    colorOf = (h) => (top[h] >= colors.length ? OTHER_GREY : share[h] >= settings.majority ? colors[top[h]] : theme.mixed);
  } else if (dateShown()) {
    const day = treeDates(structure, settings.colors), { step, colors } = dateScale(settings.colors);
    colorOf = (h) => (day[h] ? colors[step[day[h]]] : OTHER_GREY);
  }
  // (the root's rank hidden, its lines from the centre are left out: the
  // others start at the first ring, leaving the middle empty)
  treeHits = settings.showTree
    ? drawTree(ctx, structure, branches, drawn, R, radii, colorOf, win, innerRing(), item?.h ?? null, focus?.arc === true, near, clade)
    : null;

  // the taxa on screen, per ring (null: no tree drawn, none), for the line
  // over the circle
  const shownCounts = treeHits && onScreen(structure, treeHits, w, h, innerRing(), radii.map((r) => r * R * win.k));
  screenCounts = shownCounts;

  // The lines of context, centred over and under the circle, each halfway
  // between it and the window's edge (see wfoInfo for the one under it):
  // over it, the view (the taxa on screen, each on its own, bundled or not,
  // all accepted; the ranks of those taxa; no synonyms nor unchecked names, the
  // tree drawing none; set apart, the zoom). Both measured at once, then
  // both placed; again only when the text or the circle changes.
  const text = [
    `${num(shownCounts ? shownCounts.reduce((sum, c) => sum + c, 0) : 0)} taxa`,
    `${shownCounts ? shownCounts.filter((c) => c > 0).length : 0} of ${allRanks.length} ranks`,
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
loadNames().then(() => { shown = null; pointAt(); searchReady(); }, () => {});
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
    // major group hidden)
    if (key !== structureOf) {
      [structure, structureOf, focus, fly] = [treeStructure(data, ranks, settings.hiddenGroups, depth), key, null, null];
      if (selected?.hit) selected = structure.ring[selected.node] >= 0 ? taxon(selected.node, selected.arc, selected.clade) : null;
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
// (the biomes' and continents' legends: each, then light grey and grey for
// the clades without one)
const legend = (kind, unknown) => [...data.inf[kind].map((name) => [name, TRAIT_COLORS[kind][name] ?? OTHER_GREY]),
  ["mixed", "var(--mixed-text)"], [unknown, OTHER_GREY]];
const lists = { groups: data.inf.groups, colors: { groups: groupColors },
  biomes: legend("biomes", "no biome known"), continents: legend("continents", "no range known"), dates: Object.fromEntries(Object.keys(DATES).map((kind) => [kind, dateScale(kind)])) };
showTheme();
const refreshControls = buildControls(settingsColumn, CONTROLS, () => { showTheme(); refreshControls(); update(); }, lists);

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
const rankOf = (e) => e.target.closest?.("li")?.dataset.rank ?? null;
// (a rank hidden is as no rank)
const shownRankOf = (e) => {
  const name = rankOf(e);
  return name === null || rankRows.get(name).row.classList.contains("hidden") ? null : name;
};
function pointRank(name) {
  if (name === hoveredRank) return;
  hoveredRank = name;
  if (quiet && quiet.rank !== name) quiet = null;
  pointAt();
}
rankList.addEventListener("pointerover", (e) => pointRank(shownRankOf(e)));
rankList.addEventListener("pointerleave", () => pointRank(null));
rankList.addEventListener("click", (e) => {
  const name = shownRankOf(e);
  if (name !== null) toggle({ rank: name });
});

update();
window.addEventListener("resize", update);

// Two-finger scroll or pinch zooms around the pointer, dragging pans,
// double-click resets; clicking the tree selects what is there (see selectAt);
// pointing at it names what is there (see pointAt). Chrome and Firefox report a pinch as a wheel event with
// ctrlKey set; Safari sends its own gesture events, so while one is under way
// its wheel events are ignored to keep from zooming twice.
// Zooming magnifies the tree as it flows; once the zoom has stayed put for
// FLOW_DELAY, the tree flows again for it, moving there over MOVE_TIME (see
// treeMove), the taxon under the pointer where the zoom ended kept in place,
// or, all the way out, turning back upright. All the way out, it flows for 1× at once.
const FLOW_DELAY = 400;   // ms
let flowTimer;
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
  clearTimeout(flowTimer);
  flowTimer = setTimeout(() => {
    // (all the way out, the tree turns back upright, as it was at first)
    if (view.k === 1) {
      if (flowZoom === 1 && view.rot === 0) return;
      upright = true;
    } else if (flowZoom === view.k) return;
    else anchor = anchorAt(px, py);
    flowZoom = view.k;
    moveNext = true;
    update();
  }, FLOW_DELAY);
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
// tree under a pointer that stays put); in the ranks' panel, a rank shown.
// What is pointed at stands out (see drawTree), and the search's field, while
// empty, names it, greyed (see showField). Clicking it selects it: it stands
// out, the field holds its name, and the inspector, under the field, tells
// all of it, its IDs linked to their pages; until a click anywhere in the
// tree or the ranks, a double-click, Escape or the cross beside the field.
// While something is selected, nothing else is pointed at or selected: it
// goes first, and is unselected before another is. A taxon picked in the
// search, or by a link in the inspector, is selected in its place (see pick).
const inspector = document.getElementById("inspector"), inspectorLines = document.getElementById("inspector-lines");
let pointer = null;   // where the pointer is over the canvas, in screen px (null: off it, or dragging)
let shown = null;     // what the inspector shows, as a key: kept while it does not change (null: nothing)
// a taxon pointed at in the inspector, by its row: it stands out in place of
// what is selected, which the field and the inspector still show (null: none)
let previewed = null;
// where a click unselected, in screen px, or the rank row it was on: nothing
// pointed at until the pointer is QUIET_REACH away, or on another row (null: none)
let quiet = null;
const QUIET_REACH = 4;   // px
canvas.addEventListener("pointermove", (e) => {
  pointer = e.buttons ? null : { x: e.clientX, y: e.clientY };
  if (quiet && (quiet.x === undefined || Math.hypot(e.clientX - quiet.x, e.clientY - quiet.y) > QUIET_REACH)) quiet = null;
  pointAt();
});
canvas.addEventListener("pointerleave", () => {
  pointer = null;
  pointAt();
});
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") select(null);
});
// Taxon x of the tree, by its arc or not, to select (see `selected`), with
// its node, the taxon kept when the tree is built again (see update); with
// `clade`, as a bundle was clicked, standing for all it holds, as the zoom
// opens it (see drawTree). The root, at the centre, has no line of its own:
// always by its arc, its children's lines standing out.
function taxon(x, arc, clade = false) {
  return { x, node: x < structure.ring.length ? x : parentNode(structure, x), hit: drawnHit(x), arc: arc || x === 0, clade };
}
// whether a and b, as `selected`, are the same (both null too): the same
// rank, or the same item drawn, by its arc or not
const same = (a, b) => a === b || (a !== null && b !== null
  && (a.rank !== undefined ? a.rank === b.rank : a.hit.h === b.hit?.h && a.arc === b.arc));
// (the field giving up what is typed for it: see showField)
function select(thing) {
  selected = thing;
  typing = false;
  previewed = null;
  pointAt();
  update();
}
// (while something is selected, any click unselects it, whatever is there,
// and nothing is pointed at until the pointer moves on: see `quiet`)
function toggle(thing) {
  if (selected === null) return select(thing);
  quiet = pointer ? { ...pointer } : { rank: hoveredRank };
  select(null);
}
// a click at (x, y): select the item there, by its line or its arc
function selectAt(x, y) {
  const hit = treeAt(x, y);
  pointer = { x, y };
  toggle(hit && taxon(hit.h, hit.arc === true, hit.bundle === true));
}
function pointAt() {
  // (what is drawn for the taxon selected now, as the zoom opens bundles or
  // folds it into one)
  if (selected?.hit) selected.hit = drawnHit(selected.x);
  locate.disabled = !(selected?.hit || selected?.rank !== undefined);
  // what is under the pointer, looked for once, which a click acts on
  const under = pointer ? treeAt(pointer.x, pointer.y) : null;
  // what stands out: what is selected, else what is pointed at
  const pointed = quiet ? null : hoveredRank !== null ? { rank: hoveredRank } : under && { x: under.h, hit: under, arc: under.arc === true, clade: under.bundle === true };
  const now = selected ?? pointed;
  // (a click selects what is pointed at while nothing is selected)
  canvas.style.cursor = under && selected === null && !quiet ? "pointer" : "";
  rankList.classList.toggle("locked", selected !== null || quiet !== null);
  // (what is previewed stands out instead, for as long as it is pointed at)
  const out = previewed !== null && structure.ring[previewed] >= 0 ? taxon(previewed, false) : now;
  const changed = !same(out, focus);
  // (a copy, as the taxon selected changes its hit with the zoom)
  focus = out && { ...out };
  if (changed) update();
  // A rank shown, or a taxon: the one picked in the search (even while in a
  // bundle) or clicked, or pointed at, or for a run, its node (-1: none).
  const rank = now?.rank === undefined ? undefined : shownRank(now.rank);
  const t = structure, n = t.ring.length;
  let x = rank || !now?.hit ? -1 : now.x;
  if (x >= n) x = parentNode(t, x);
  // its name in the field: what is selected held, what is pointed at greyed
  const full = now !== null && now === selected, name = rank ? rank.name : x >= 0 ? field(x, 0) : "";
  [held, hint] = full ? [name, ""] : ["", name];
  showField();
  // under it, all of what is selected (a rank's on the tree, its taxa on
  // screen as they were drawn; a taxon's lineage as the tree has it); nothing
  // while it is only pointed at. Again for another theme, its bars' colors.
  const key = !full || (!rank && x < 0) ? null
    : `${rank ? `${rank.name} ${screenCounts?.[rank.index]}` : x} ${structureOf} ${document.documentElement.dataset.theme}`;
  if (key === shown) return;
  shown = key;
  inspector.hidden = key === null;
  // (the links pointed at go, without a pointerleave)
  previewed = null;
  if (key === null) return inspectorLines.replaceChildren();
  inspectorLines.replaceChildren(...inspectorCells(rank ? rankLines(rank) : taxonLines(x)));
}

// The inspector's cells, from what it says (see taxonLines and rankLines):
// a section's title, across the panel, over a hairline; and each line its
// label, then its text, two cells of the inspector's grid (with no label,
// its text across both). A line's text is a string, or a list, one item per
// line, each its text or [text, page or row] linked; or one of the kinds
// below, by its key: `counts`, [figure, words] each, the figures aligned;
// `rows`, [name, row, aside, class] each, linked by its row (if any), the
// aside to the right in grey; `lineage`, the same, a step further in each;
// `bars`, [name, share, color] each, a bar under each, and a note.
function inspectorCells(list) {
  const el = (tag, className, text) => {
    const e = document.createElement(tag);
    if (className) e.className = className;
    return text === undefined ? e : setText(e, text);
  };
  // (a link to a page, or to a taxon by its row: pointing at it makes it
  // stand out, as its line in the tree, and clicking it picks it, as in the
  // search, the view left where it is)
  const link = (text, href) => {
    if (typeof href !== "number") return setText(Object.assign(document.createElement("a"), { href, target: "_blank", rel: "noopener" }), text);
    const a = setText(Object.assign(document.createElement("a"), { href: "#" }), text);
    const preview = (x) => { previewed = x; pointAt(); };
    a.addEventListener("pointerenter", () => preview(href));
    a.addEventListener("pointerleave", () => preview(null));
    a.addEventListener("click", (e) => { e.preventDefault(); pick(href); });
    return a;
  };
  const kinds = {
    counts: (rows) => {
      const value = el("div", "counts");
      for (const [figure, words] of rows) value.append(el("span", "num", figure), el("span", "", words));
      return value;
    },
    lineage: (rows) => kinds.rows(rows, true),
    rows: (rows, steps = false) => {
      const value = el("div", "rows");
      rows.forEach(([name, row, aside, className], i) => {
        const line = el("div", className);
        if (steps) line.style.setProperty("--step", `${4 * i}px`), (line.style.paddingLeft = `${4 * i}px`);
        line.append(typeof row === "number" ? link(name, row) : el("span", "", name), el("span", "aside", aside));
        value.append(line);
      });
      return value;
    },
    bars: ({ rows, note }) => {
      const value = el("div", "bars");
      for (const [name, share, color] of rows) {
        const bar = el("div", "bar"), fill = el("div");
        fill.style.width = `${Math.max(1, 100 * share)}%`;
        fill.style.background = shownColor(color);
        bar.append(el("span", "", name), el("span", "num", `${Math.round(100 * share)}%`), el("div", "track"));
        bar.lastChild.append(fill);
        value.append(bar);
      }
      if (note) value.append(el("div", "note", note));
      return value;
    },
  };
  const cells = [];
  for (const entry of list) {
    if (typeof entry === "string") {
      cells.push(el("div", "section", entry));
      continue;
    }
    let [label, text, className, href] = entry;
    const kind = text && !Array.isArray(text) && typeof text === "object" ? Object.keys(text)[0] : null;
    const empty = kind ? !(text[kind].length ?? text[kind].rows.length) : !text.length;
    // (nothing to say: the placeholder, unlinked)
    let value;
    if (empty) value = el("div", "none", NONE);
    else if (kind) value = kinds[kind](text[kind]);
    else if (Array.isArray(text)) {
      value = el("div", `items ${className}`);
      value.append(...text.map((item) => (Array.isArray(item) ? link(...item) : el("div", "", item))));
    } else {
      value = href ? link(text, href) : el("div", "", text);
      if (className) value.className = className;
    }
    // (a line of more than one, set apart from the others: see .multi)
    const multi = !empty && (kind ? kind === "bars" || text[kind].length > 1 : Array.isArray(text) && text.length > 1);
    // (with no label, across the panel)
    if (label === null) {
      value.classList.add("wide");
      if (multi) value.classList.add("multi");
      cells.push(value);
      continue;
    }
    const labelCell = el("div", "label", label);
    if (multi) [labelCell, value].forEach((cell) => cell.classList.add("multi"));
    cells.push(labelCell, value);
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
// (the field waits for the names, see `names`)
function searchReady() {
  searchInput.disabled = false;
}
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
    // (on press, before the field loses focus)
    if (!out) li.addEventListener("pointerdown", (e) => { e.preventDefault(); pick(x); });
    return li;
  });
  if (!items.length && names && typing && searchInput.value.trim().length >= 2) {
    items.push(Object.assign(document.createElement("li"), { className: "empty", textContent: "no taxa found" }));
  }
  searchList.replaceChildren(...items);
  searchList.hidden = !items.length || document.activeElement !== searchInput;
}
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
  } else if (e.key === "Enter" && active >= 0) pick(results[active]);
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
// Pick row x, if in the tree: select it, standing out as what is drawn for
// it (see drawnHit), wherever the view is; as the zoom changes, what is
// drawn for it then (see pointAt).
function pick(x) {
  searchInput.blur();
  if (structure.ring[x] >= 0) select(taxon(x, false));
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
// (to the taxon picked, not the bundle drawn for it, or the rank)
locate.addEventListener("click", () => {
  if (selected?.hit || selected?.rank !== undefined) flyTo(selected);
});
// Fly to what is selected: a taxon, its branch from the root out to it, or a
// rank, all of its taxa. Over FLY_TIME, slow at both ends, the zoom goes in
// ratio from where it is to as far as that fits the frame (see flyFrame),
// at least 1×, the tree flowing for that zoom, and the box round what is
// drawn for it (see pathBox and rankBox) glides to the
// middle of the frame (all the way out, the tree stays in the middle of the
// window; see flyPlace): x's point, on its line or the bundle's that holds
// it as the zoom opens them, or the tree's centre, for a rank. The tree
// keeps its flow while flying; FLOW_DELAY after it lands, it flows for the
// new zoom, moving there as after a zoom (see treeMove), x turned to stay
// where it landed. Zooming, panning or a double-click stops it.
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
  const left = document.getElementById("settings").getBoundingClientRect().right;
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
  [anchor, upright, moveNext] = [null, false, false];
  fly = { x, k0: view.k, k1, start: performance.now(), s0: null,
    off: [fx - w / 2 - ((b.x0 + b.x1) / 2) * k1 * R, fy - h / 2 - ((b.y0 + b.y1) / 2) * k1 * R] };
  update();
}
// A box, in R at 1×, round points of the tree added to it (see boxAdd).
const newBox = () => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
function boxAdd(b, X, Y) {
  [b.x0, b.y0, b.x1, b.y1] = [Math.min(b.x0, X), Math.min(b.y0, Y), Math.max(b.x1, X), Math.max(b.y1, Y)];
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
// its own, and over its children the arc of one open. Each flow worked out
// once (see flowAt).
function rankBox(layout, r, radii) {
  const t = structure, { openAt } = layout, inner = innerRing();
  const boxes = new Map();
  return (p) => {
    if (boxes.has(p)) return boxes.get(p);
    const flow = flowAt(layout, p);
    const drawn = { openAt, p, flow }, b = newBox(), turn = view.rot;
    for (const i of t.atRank[r]) {
      const h = drawnIn(openAt, p, i), a = drawnAngle(drawn, h) + turn, r1 = radii[t.ring[i]], r0 = radii[Math.max(t.from[i], inner)];
      for (const rr of [r0, r1]) boxAdd(b, rr * Math.sin(a), -rr * Math.cos(a));
      // (a node's own edges are its line: its halves' first and last, see treeFlow)
      if (h === i && openAt[i] < p) {
        const lo = t.lo[i], hi = t.hi[i] >= 0 ? t.hi[i] : lo;
        const first = openAt[lo] < p ? flow.edge0[lo] : flow.mid[lo], last = openAt[hi] < p ? flow.edge1[hi] : flow.mid[hi];
        boxArc(b, r1, first + turn, last + turn, 0, 0);
      }
    }
    boxes.set(p, b);
    return b;
  };
}
// The flight's progress at this frame, 0 to 1, its zoom set for it (the
// tree's flow kept until it lands, see draw).
function flyZoom() {
  const e = Math.min(1, (performance.now() - fly.start) / FLY_TIME);
  view.k = fly.k0 * (fly.k1 / fly.k0) ** ease(e);
  return e;
}
// Once the tree has flowed for the frame (`layout`, see layoutOf), pan the
// view to put the flight's item where it is on its way at progress e, for
// what is flown to to land in the middle of the frame (see flyTo): its point
// on its ring (a run's, where its line starts), on its line or on the
// bundle's that holds it (see drawnHit), as the zoom opens them; the tree's
// centre, for a rank.
function flyPlace(layout, radii, R, cx, cy, e) {
  const t = structure, n = t.ring.length, { x } = fly;
  layout.move = null;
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

// The line or arc of the last drawing (see drawTree) nearest (x, y), in
// screen px, if within HOVER_REACH of it or half a line gap, whichever is
// further: the line gap keeps lines that far apart; or the root, when
// shown, within HOVER_REACH or a line gap of the centre (null: none).
function treeAt(x, y) {
  if (!treeHits) return null;
  let best = null, least = Math.max(HOVER_REACH, settings.lineGap / 2);
  // (the lines' distances compared squared)
  let least2 = least * least;
  for (const hit of treeHits.lines) {
    const dx = hit.x1 - hit.x0, dy = hit.y1 - hit.y0, length2 = dx * dx + dy * dy;
    // the nearest point of the line, f of the way along it
    const f = length2 > 0 ? Math.max(0, Math.min(1, ((x - hit.x0) * dx + (y - hit.y0) * dy) / length2)) : 0;
    const ex = x - hit.x0 - f * dx, ey = y - hit.y0 - f * dy, d2 = ex * ex + ey * ey;
    if (d2 < least2) [best, least2] = [hit, d2];
  }
  least = Math.min(least, Math.sqrt(least2));
  // an arc only beside it, at its angles: from the centre, the angle as the
  // layout's (clockwise from the top)
  const ax = x - treeHits.X, ay = y - treeHits.Y, r = Math.hypot(ax, ay), a = Math.atan2(ax, -ay);
  for (const hit of treeHits.arcs) {
    const d = Math.abs(r - hit.r);
    if (d < least && turnFrom(a, hit.a0) <= hit.a1 - hit.a0) [best, least] = [hit, d];
  }
  // the root, shown, at the centre, by its arc (see taxon), over the lines
  // that start there
  if (structure.ring[0] >= 0 && r < Math.max(HOVER_REACH, settings.lineGap)) best = { h: 0, arc: true, bundle: false };
  return best;
}

// What the inspector says of taxon h (see inspectorCells), its name in the
// search's field (see pointAt): its rank, its status only when not Valid,
// as nearly all are; its authorship; where its name was published (its
// basionym left out, so rarely known); who curates it, and when WFO added
// and last changed it; the synonyms of its name; its pages, WFO's, IPNI's
// and POWO's (or a checklist's), one line each. Under its own title, its
// branch, the shown taxa it is in, from the centre out, each linked, then
// it, then its clade's taxa at each shown rank going out, each with its
// rank. Its biomes, and its continents, each under its own title (see
// traitLine). Every line always, its text empty where there is nothing to
// say (see NONE); without the names yet (see `names`), only what the binary
// has.
function taxonLines(h) {
  const t = structure, n = t.ring.length, { inf, level, n_synonyms, status, source } = data;
  const date = (d) => (d ? new Date(d * 86400000).toISOString().slice(0, 10) : "");
  const lines = [];
  const named = inf.statuses[status[h]];
  lines.push(["rank", [inf.ranks[level[h]], named !== "Valid" && named].filter(Boolean), ""]);
  lines.push(["authorship", field(h, 2), ""]);
  lines.push(["published", field(h, 3), "published"]);
  lines.push(["curator", inf.sources[source[h]] ?? "", ""]);
  lines.push(["added", date(data.created[h]), ""]);
  lines.push(["changed", date(data.modified[h]), ""]);
  lines.push(["synonyms", n_synonyms[h] ? num(n_synonyms[h]) : "", ""]);
  // its pages, one line each, by site, the ID or address they go by: WFO's
  // (by the WFO ID); IPNI's (by the IPNI ID); and the one WFO refers to,
  // Kew's Plants of the World Online for most (by the IPNI ID too) or a
  // checklist's site (its address)
  const id = field(h, 1), ipni = field(h, 5), page = field(h, 6);
  lines.push(["WFO", id, "", `https://www.worldfloraonline.org/taxon/${id}`]);
  lines.push(["IPNI", ipni, "", `https://www.ipni.org/n/${ipni}`]);
  if (page === "*" && ipni) lines.push(["POWO", ipni, "", `https://powo.science.kew.org/taxon/urn:lsid:ipni.org:names:${ipni}`]);
  else if (/^https?:\/\//.test(page)) {
    const { hostname, pathname, search } = new URL(page), site = hostname.replace(/^www\./, "");
    if (site === "powo.science.kew.org") lines.push(["POWO", pathname.split(":").pop(), "", page]);
    else lines.push(["page", `${site}${pathname}${search}`, "", page]);
  } else lines.push(["POWO", "", ""]);
  lines.push("Branch");
  // its branch: the shown taxa it is in, from the centre out, then it, then
  // going out, how many taxa its clade holds at each shown rank
  const branch = [];
  for (let g = t.outer[h]; g >= 0; g = t.outer[g]) if (g < n && field(g, 0)) branch.push([field(g, 0), g, inf.ranks[level[g]]]);
  branch.reverse().push([field(h, 0) || NONE, null, inf.ranks[level[h]], "self"]);
  const atLevel = new Uint32Array(inf.ranks.length + 1);
  for (let x = h + 1; x < t.end[h]; x++) if (t.ring[x] >= 0) atLevel[level[x]]++;
  atLevel.forEach((count, l) => count && branch.push([num(count), null, inf.ranks[l] ?? "unranked", "count"]));
  lines.push([null, { lineage: branch }]);
  lines.push("Biome");
  lines.push([null, traitLine("biomes", h), ""]);
  lines.push("Continents");
  lines.push([null, traitLine("continents", h), ""]);
  return lines;
}

// What the inspector says of a rank shown (see presentRanks), as of a taxon
// (see taxonLines; its name in the search's field): its taxa in the tree, in
// WFO and on screen (see onScreen); their children shown, the median and the
// most, whose, linked; when WFO added and last changed them: the first and
// last known, and the median. Then under their own titles, their major
// groups, most first, each with its share, as bars in the groups' colors,
// those under 1% only counted; and the largest, by species, the first
// RANK_LARGEST, each a link that selects it (see pick).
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
  const day = (d) => new Date(d * 86400000).toISOString().slice(0, 10);
  const lines = [];
  lines.push(["in the tree", num(taxa.length), ""]);
  lines.push(["in WFO", num(rank.count), ""]);
  lines.push(["on screen", screenCounts ? num(screenCounts[k]) : "", ""]);
  lines.push(["children", mostKids ? [`median ${num(median)}`, [`most ${num(mostKids)}, ${field(mostOf, 0)}`, mostOf]] : [], ""]);
  for (const [label, kind] of [["added", "added"], ["changed", "changed"]]) {
    const known = dates[kind];
    lines.push([label, known.length ? [`${day(known[0])} – ${day(known[known.length - 1])}`, `median ${day(known[known.length >> 1])}`] : [], ""]);
  }
  // (the groups as they color the tree, those under 1% folded into one note)
  lines.push("Groups");
  const order = [...groups.keys()].filter((g) => groups[g] > 0).sort((a, b) => groups[b] - groups[a]);
  const rows = order.map((g) => [g === inf.no_group ? "no group" : inf.groups[g], groups[g] / taxa.length, groupColors[g] ?? OTHER_GREY]);
  const shownRows = rows.filter(([, share]) => share >= 0.01);
  lines.push([null, { bars: { rows: shownRows, note: rows.length > shownRows.length ? `${rows.length - shownRows.length} more, under 1% each` : "" } }]);
  lines.push("Largest");
  lines.push([null, { rows: largest.filter((x) => data.n_species[x] > 1).map((x) => [field(x, 0) || NONE, x, `${num(data.n_species[x])} species`]) }]);
  return lines;
}

// The values of TRAITS[kind] of item h's species (see speciesTallies), most
// first, each with its share of the species with any and its color, as bars
// (see inspectorCells), those under 1% only counted, in a note with how many
// species have any: "wet tropical" 72%, "temperate" 20%, "1 more, under 1%,
// of 1,234 species" (with a mask, a species counted in each of its own, the
// shares may add up to more than 100%). A single species, its own, as a
// list; a taxon below one, its species'; none for none.
function traitLine(kind, h) {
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
  if (all <= 1) return order.map((k) => inf[kind][k]);
  const rows = order.map((k) => [inf[kind][k], tally[k] / all, TRAIT_COLORS[kind][inf[kind][k]] ?? OTHER_GREY]);
  const shownRows = rows.filter(([, share]) => share >= 0.01), more = rows.length - shownRows.length;
  return { bars: { rows: shownRows, note: `${more ? `${more} more, under 1%, ` : ""}of ${num(all)} species` } };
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
