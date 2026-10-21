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

// The data, from data/ (see vite.config.js: the build copies them, hashed).
const DATA = {
  inf: new URL("../data/web_inf.json", import.meta.url),
  int: new URL("../data/web_int.bin", import.meta.url),
  txt: new URL("../data/web_txt.txt.gz", import.meta.url),
};
const SETTINGS = new URL("settings.json", import.meta.url);

// The principal ranks of botanical nomenclature: the main ranks (they set the
// ring spacings), flush in the ranks' panel.
const MAIN_RANKS = ["kingdom", "phylum", "class", "order", "family", "genus", "species"];

const settings = {
  layout: "ranks",      // where the taxa sit: one of LAYOUTS
  lineWidth: 0.3,       // px, every line: the tree's and the rings, highlighted or not
  hoverWidth: 1.6,      // px, the lines of what is pointed at or selected (see pointAt)
  mainGap: 2,           // extra space before each main ring, in steps (0: none)
  innerRadius: 0.2,     // the first ring round the centre, × the outer radius
  lineGap: 4,           // px, the room each line drawn has, at its end (see treeRoom)
  gapShare: 0,          // share of the circle the gaps between major groups take (0: none)
  showTree: true,       // the tree layer: the dendrogram's lines and arcs
  showRanks: true,      // the ranks layer: the rings
  ringOpacity: 0.2,     // of the rings, black (0: invisible)
  markOpacity: 0.6,     // of the rings marked, those of what stands out (see pointAt)
  hiddenRanks: new Set(),   // ranks left out of the tree
  showRoot: false,      // the first rank's (kingdom's) lines, from the centre to the first ring
  hiddenGroups: new Set(),  // major groups left out of the tree, subtrees and all
  colors: "none",       // what the lines' colors show: one of COLORINGS
  majority: 0.5,        // the least share of a clade's species in one biome, or continent, that colors it (see treeStructure)
  // (the glow's opacity and blur, not in the panels: settings.json alone changes them)
  showGlow: true,       // the glow layer: the lines' colors, blurred, behind everything (see drawGlow)
  glowOpacity: 0.5,     // of the glow, where the lines are densest and agree (0: invisible)
  glowBlur: 32,         // px, how far the glow's colors blend: its blur's standard deviation (its opacity's, GLOW_NEAR of it)
  night: matchMedia("(prefers-color-scheme: dark)").matches,   // the night colors (see THEMES); until saved, as the system is
};

// The layouts, [value, label]: each taxon on its rank's ring, or one ring out
// from its parent (see treeStructure).
const LAYOUTS = [
  ["ranks", "rank rings"],
  ["depth", "depth"],
];

// What the lines' colors can show, [value, label]: nothing (all black), each
// major group, or each clade's biome or continent (see treeStructure).
const COLORINGS = [
  ["none", "none"],
  ["groups", "major groups"],
  ["biomes", "biomes"],
  ["continents", "continents"],
  ["added", "date added"],
  ["changed", "date changed"],
  ["published", "year published"],
];

// What the lines' colors can show of the species (see treeStructure), by
// COLORINGS value: the column with each species' (an infraspecific taxon's,
// its species'), and the list of the data that names them: one per species,
// its index in the list, or with `mask`, as many as it has, a bit each.
const TRAITS = {
  biomes: { column: "biome" },
  continents: { column: "continent", mask: true },
};
// (whether the lines show one of TRAITS)
const traitShown = () => settings.colors in TRAITS;
// What the lines' colors can show in time, by COLORINGS value: the column
// with each taxon's date (see treeStructure for a run's), in days, WFO's
// record's, or with `years`, in years, its name's publication, the scale
// starting no earlier than `from`. Those with the same `scale` share their
// colors, so that a record changed reads no older than when it was added.
const DATES = {
  added: { column: "created", scale: "record" },
  changed: { column: "modified", scale: "record" },
  // (botanical nomenclature starts in 1753, with Linnaeus' Species Plantarum)
  published: { column: "year", scale: "years", years: true, from: 1753 },
};
const dateShown = () => settings.colors in DATES;
// (whether the glow is shown: the lines have colors to glow with)
const glowShown = () => settings.showGlow && settings.colors !== "none";
// The scale of each of DATES, worked out once per scale, over the known dates
// of its kinds, in its unit, each no earlier than `from`: `step`, each date's
// step among its DATE_STEPS colors; `colors`, YEAR_RAMP's in years,
// DATE_RAMP's in days, and `labels`, the years of its first, middle (half the
// taxa before) and last dates (none known: none). The steps hold as many taxa each, so that the colors spread over
// the taxa rather than over the years, most of them recent; a date spans the
// steps from the bounds it passes to those it reaches and is put in their
// middle, so that one many taxa share (most records were added on one day,
// WFO's first) sits among them rather than at their newest.
const dateScales = new Map();
function dateScale(kind) {
  const { scale, years } = DATES[kind];
  if (dateScales.has(scale)) return dateScales.get(scale);
  const kinds = Object.values(DATES).filter((k) => k.scale === scale);
  const known = new Uint16Array(kinds.reduce((sum, { column }) => sum + data[column].length, 0));
  let count = 0;
  for (const { column, from = 0 } of kinds) for (const d of data[column]) if (d) known[count++] = Math.max(d, from);
  const sorted = known.subarray(0, count).sort();
  // the first date of each step but the first
  const bounds = Array.from({ length: DATE_STEPS - 1 }, (_, i) => sorted[Math.floor(((i + 1) * count) / DATE_STEPS)] ?? Infinity);
  const step = new Uint8Array(65536);
  for (let d = 0; d < step.length; d++) step[d] = Math.round((below(bounds, d) + below(bounds, d + 1)) / 2);
  const year = (d) => (years ? d : new Date(d * 86400000).getUTCFullYear());
  const labels = count ? [sorted[0], bounds[DATE_STEPS / 2 - 1], sorted[count - 1]].map(year) : [];
  const s = { step, colors: rampColors(years ? YEAR_RAMP : DATE_RAMP), labels };
  dateScales.set(scale, s);
  return s;
}

// A control with `options` is a row
// of radio buttons, with `hides` a row of
// checkboxes, one per name in that list of the data (ticked: shown; its
// setting is the Set of unticked ones, never all), with `min` a slider, else
// a checkbox, with `legend` none: a list of names in their colors, the
// entries of that list of the data ([name, color, its text's color if not
// that] each); with `ramp` none either: the ramp of the dates shown, by that
// list ({ kind: its scale }, see dateScale), and grey for none. A control with
// `when` is greyed out, and changes nothing, while `when()` is false; with
// `hide` too, it is hidden instead.
// A control with `section` starts a new panel, with that title, which the
// controls after it join; with `folded` too, the panel is folded to its title
// at first (the spacing and style, seldom changed). A control without `label`
// has none: its panel's title says what it is; with `holds`, the element of
// that id is moved in instead (the ranks' list, see listRanks). The panels go
// one under another on the left, in this order: that in which the settings
// apply.
// Sliders with `log` move in equal ratios, not equal steps, and round to one
// decimal; with `zero` too, their first step is 0. Every slider shows its
// value with as many decimals as its step has (one for `log`), so the number
// keeps its width while dragged.
const CONTROLS = [
  { section: "Tree Layout", key: "layout", options: LAYOUTS },
  { section: "Visible Layers", key: "showTree", label: "tree" },
  { key: "showRanks", label: "ranks" },
  { key: "showGlow", label: "glow", when: () => settings.colors !== "none" },
  { key: "night", label: "night mode" },
  { section: "Color Scheme", key: "colors", options: COLORINGS },
  { key: "majority", label: "majority", min: 0.5, max: 1, step: 0.01, when: traitShown },
  { key: "biomeLegend", legend: "biomes", when: () => settings.colors === "biomes", hide: true },
  { key: "continentLegend", legend: "continents", when: () => settings.colors === "continents", hide: true },
  { key: "dateLegend", ramp: "dates", when: dateShown, hide: true },
  { section: "Filter Groups", key: "hiddenGroups", hides: "groups" },
  { section: "Taxonomic Ranks", holds: "ranks" },
  { section: "Ring Spacing", folded: true, key: "lineGap", label: "line spacing", min: 0.5, max: 50, log: true, zero: true },
  { key: "gapShare", label: "group gaps", min: 0, max: 0.5, step: 0.01 },
  { key: "innerRadius", label: "inner ring radius", min: 0.1, max: 0.8, step: 0.01 },
  { key: "mainGap", label: "main rank gap", min: 0, max: 9, step: 0.1, when: () => settings.layout === "ranks" },
  { section: "Line Style", folded: true, key: "lineWidth", label: "line width", min: 0.1, max: 3, step: 0.1 },
  { key: "hoverWidth", label: "highlight width", min: 0.1, max: 6, step: 0.1 },
  { key: "ringOpacity", label: "ring opacity", min: 0, max: 1, step: 0.01 },
  { key: "markOpacity", label: "marked ring opacity", min: 0, max: 1, step: 0.01 },
];
const LOG_STEPS = 1000;     // slider positions of a log control

const TURN = 2 * Math.PI;   // a full turn, in radians
// How far round from angle `from` the angle a is, clockwise: 0 to a turn.
const turnFrom = (a, from) => (((a - from) % TURN) + TURN) % TURN;
// The colors a day (light) or night (dark) page needs of its own: the
// tree's, where it has no other (`ink`); the rings' (`ring`, as r, g, b); a
// clade's with no biome or continent of its own (`mixed`, nearer the page
// than the rest, so the others stand out), and the glow's OKLCH lightness
// (`glowL`, see drawGlow). The page's own, in index.html, which sets which
// is in use (see showTheme).
const THEMES = {
  light: { ink: "#000", ring: "0, 0, 0", mixed: "#c8c6c0", glowL: 0.86 },
  dark: { ink: "#eee", ring: "238, 238, 238", mixed: "#4a4945", glowL: 0.3 },
};
let theme = THEMES[document.documentElement.dataset.theme] ?? THEMES.light;
// The major groups' colors, when shown: nine hues 40° apart in OKLCH, all at
// lightness 0.55 and chroma 0.16 (or the most sRGB holds, 0.10 for the
// teal), so they stay vivid on a hairline; the cyan darker (0.45, 0.08), apart
// from the teal. They are handed out around the circle from the largest
// group, in this order, which keeps neighbouring sectors (12 o'clock included) apart
// for colour-blind readers (worst neighbouring ΔE 9.2) and everyone else
// (18.0), all at 3:1 or more against the page. Groups past the ninth by size
// fold into grey.
const GROUP_PALETTE = ["#2171cc", "#ac5800", "#01856f", "#7a59c3", "#438502", "#a74696", "#867003", "#026071", "#bc3f53"];
const OTHER_GREY = "#7b7a78";
// The dates' colors, oldest to newest: blue to red, the newest red, through
// purple rather than a grey that would read as a date unknown, itself grey;
// both ends at 3:1 or more against the page, for a hairline. Blended in
// OKLCH ([lightness, chroma, hue]), so the purple keeps its chroma. In
// DATE_STEPS steps, so that the lines go in few strokes. The years published,
// over centuries rather than the dataset's few decades, have their own: green
// to amber, through olive, so the two scales are not read as one.
const DATE_RAMP = [[0.53, 0.15, 256], [0.57, 0.186, 385]];
const YEAR_RAMP = [[0.52, 0.12, 160], [0.62, 0.15, 60]];
const DATE_STEPS = 32;
const rampColors = (ramp) => Array.from({ length: DATE_STEPS }, (_, i) => {
  const e = i / (DATE_STEPS - 1), [L, C, H] = ramp[0].map((v, k) => v + (ramp[1][k] - v) * e);
  return `rgb(${oklchRgb(L, C, H).join(", ")})`;
});
// An OKLCH color (H in degrees) in sRGB, [r, g, b] from 0 to 255, clipped to
// what sRGB holds; into `out`, kept by a caller converting many (see
// drawGlow).
function oklchRgb(L, C, H, out = [0, 0, 0]) {
  const a = C * Math.cos((H * Math.PI) / 180), b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  out[0] = srgbByte(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  out[1] = srgbByte(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  out[2] = srgbByte(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  return out;
}
// (a linear sRGB channel, encoded, 0 to 255)
function srgbByte(c) {
  return Math.round(255 * Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)));
}
// The OKLCH hue, in degrees, of a color as "#rrggbb".
function hueOf(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b,
    0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return (Math.atan2(bb, a) * 180) / Math.PI;
}
// The biomes' colors, from the same hues: the tropics green to cyan, the dry
// tropics ochre, the subtropics green, deserts brown, the temperate zone blue
// and the cold violet. A clade with no biome holding settings.majority of its
// species is light grey (theme.mixed); one with no species of known biome
// (mosses and liverworts, all of them) grey.
const BIOME_COLORS = {
  "wet tropical": "#01856f", "montane tropical": "#026071", "seasonally dry tropical": "#867003",
  "subtropical": "#438502", "desert or dry shrubland": "#ac5800", "temperate": "#2171cc",
  "subalpine or subarctic": "#7a59c3",
};
// The continents' colors (TDWG's, as WCVP gives the native ranges), the nine
// hues again: Europe blue, Africa ochre, temperate Asia red, tropical Asia
// green-blue, Australasia brown, the Pacific cyan, North America violet,
// South America green and the Antarctic magenta. A clade with no continent
// holding settings.majority of its species, or two holding as many, light grey;
// one with no species of known range, grey.
const CONTINENT_COLORS = {
  "Europe": "#2171cc", "Africa": "#867003", "Asia-Temperate": "#bc3f53", "Asia-Tropical": "#01856f",
  "Australasia": "#ac5800", "Pacific": "#026071", "Northern America": "#7a59c3", "Southern America": "#438502",
  "Antarctic": "#a74696",
};
const TRAIT_COLORS = { biomes: BIOME_COLORS, continents: CONTINENT_COLORS };
const HOVER_REACH = 3;      // px, the least distance from a line that still points at it
const MARGIN = 24;          // px round the circle, at its narrowest
const CONTEXT_GAP = 8;      // px at least over and under each line of context, to the circle and the window's edge
// The circle's radius in a w × h window: it fills the window, MARGIN round it,
// and over and under it room for the lines of context (see draw), so that at
// zoom 1 they never cover it (at least a pixel: a window too small for the
// circle must not make it negative, which the canvas refuses to draw).
const circleRadius = (w, h) => {
  const context = Math.max(viewInfo.offsetHeight, wfoInfo.offsetHeight) + 2 * CONTEXT_GAP;
  return Math.max(1, Math.min(w / 2 - MARGIN, h / 2 - Math.max(MARGIN, context)));
};

// The tree's columns. A page loaded while web_export.py replaces the two
// files, or from a stale cache, could pair a binary with another export's
// index and misread every column: refuse a binary of the wrong size, or whose
// SHA-256 does not start with the index's `version` (checked where the
// browser offers hashing: on localhost or https).
async function load() {
  const [inf, buf] = await Promise.all([fetch(DATA.inf).then((r) => r.json()),
    fetch(DATA.int).then((r) => r.arrayBuffer())]);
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
    year: col("year", Uint16Array),
    biome: col("biome", Uint8Array),
    continent: col("continent", Uint16Array),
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
// and its place among the ranks in the tree (`index`, undefined when it has
// none; with the rank layout, its ring).
// The first, the root's, is hidden unless settings.showRoot, but stays in the
// tree, at the centre: its lines from the centre are then left out, the root
// kept. This is the one place that tells the first rank from the others. The
// taxa are counted once per data.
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
function speciesTallies(data, kind) {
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
function ringRadii(ranks, rings) {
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
function treeStructure(data, ranks, hiddenGroups, depth) {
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
function treeTraits(t, kind) {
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
function treeDates(t, kind) {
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
// lines: [angle, from ring, to ring, item]; arcs: [ring, from angle, to
// angle, item].
function treeBranches(t, { openAt, p, flow: { a0, a1, mid, line, ready } }, seen) {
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
      lines.push([mid[h], from, to, h]);
      reach(ext, mid[h]);
    } else if (h >= n) {
      // off screen, the run's middle stands in for its halves' lines in the arc
      if (seen(from, to, a0[h], a1[h])) halves(h, ext);
      else reach(ext, mid[h]);
    } else {
      lines.push([line[h], from, t.ring[h], h]);
      reach(ext, line[h]);
      if (!seen(t.ring[h], to, a0[h], a1[h])) return;
      const own = [line[h], line[h]];
      halves(h, own);
      // (none over a single line: one shorter than rounding, 1e-12 rad, is)
      if (own[1] - own[0] > 1e-12) arcs.push([t.ring[h], own[0], own[1], h]);
    }
  };
  // the root, always open, has no line, and its arc, at the centre, is none
  halves(0, [Infinity, -Infinity]);
  return { lines, arcs };
}

// The dendrogram: every line and arc of the layout in the window `win` (see
// viewWindow), one stroke per color (colorOf: an item's color, see draw;
// without it all black). In screen px, each line cut to the window's
// distances from the centre and each arc to its angles (see addArc). Lines
// start no further in than the ring `inner`. `drawn`, the tree as drawn
// (see treeBranches): which items are open and where each one's line is.
// What stands out (see pointAt) is stroked over the rest, hoverWidth wide:
// the item `hovered` (null: none), its line and those of the items it is in
// and, on each one's ring, the arc from that line to the next one out; with
// `arc` (by its arc), its own arc too and its children's lines, one level
// out; nothing else it holds, unless `clade` (a bundle selected, null:
// none), all the lines and arcs drawn inside that item, as the zoom opens
// it (a run's, open, on its node's ring). Or the rank `near` (see rankRings; null: none), the
// lines of its taxa, each from its parent's ring to its own (in a bundle,
// that stretch of the bundle's line, for the first one in it), and their
// arcs.
// Returns what it drew, for pointing at (see treeAt): the centre on screen,
// X and Y; `lines`, each { h: its item, bundle: whether it stands for more
// than h's own line, x0, y0, x1, y1 }, and `arcs`, each { h, r,
// a0, a1 }, in screen px (the angles as on screen, the view's turn added);
// and with `trace`, `glow`: every line and arc once, by color, whatever
// stands out, for the glow (see drawGlow). Without `ctx`, it only traces
// them.
function drawTree(ctx, t, { lines, arcs }, drawn, R, radii, colorOf, win, inner, hovered, arc, near, clade = null, trace = false) {
  const n = t.ring.length, paths = new Map(), highlights = new Map(), all = new Map();
  const hits = { X: win.X, Y: win.Y, lines: [], arcs: [] };
  const open = (h) => drawn.openAt[h] < drawn.p, { line } = drawn.flow;
  const lineage = new Set();   // hovered and the items it is in
  for (let g = hovered ?? -1; g >= 0; g = t.outer[g]) lineage.add(g);
  const inside = clade === null ? () => false : insideOf(t, clade);
  const colorFor = (h) => (colorOf ? colorOf(h) : theme.ink);
  const into = (stroke, color) => {
    if (!stroke.has(color)) stroke.set(color, new Path2D());
    return stroke.get(color);
  };
  // (the root's, at the centre, is none)
  for (const [ring, from, to, h] of arcs) {
    const r = radii[ring] * R;
    const ofRank = near && t.rank[h] === near.k;
    if (addArc(into((arc && h === hovered) || ofRank || inside(h) ? highlights : paths, colorFor(h)), win, r, from, to)) {
      hits.arcs.push({ h, arc: true, r: win.k * r, a0: from + win.rot, a1: to + win.rot });
    }
    if (trace) addArc(into(all, colorFor(h)), win, r, from, to);
  }
  for (const [a, from, to, h] of lines) {
    if (to <= inner || !win.spans(a, a)) continue;
    const r0 = Math.max(radii[Math.max(from, inner)] * R, win.rMin), r1 = Math.min(radii[to] * R, win.rMax);
    if (r0 > r1) continue;
    const color = colorFor(h);
    const p = into(lineage.has(h) || (arc && parentNode(t, h) === hovered) || inside(h) ? highlights : paths, color);
    win.moveTo(p, r0, a);
    win.lineTo(p, r1, a);
    if (trace) {
      const q = into(all, color);
      win.moveTo(q, r0, a);
      win.lineTo(q, r1, a);
    }
    if (near && near.to[h] !== RANK_NONE) {
      const s0 = Math.max(r0, radii[near.from[h]] * R), s1 = Math.min(r1, radii[near.to[h]] * R);
      if (s0 < s1) {
        const q = into(highlights, color);
        win.moveTo(q, s0, a);
        win.lineTo(q, s1, a);
      }
    }
    const sa = win.k * Math.sin(a + win.rot), ca = win.k * Math.cos(a + win.rot);
    const bundle = !open(h) && bundled(t, h);
    hits.lines.push({ h, bundle, x0: win.X + r0 * sa, y0: win.Y - r0 * ca, x1: win.X + r1 * sa, y1: win.Y - r1 * ca });
  }
  // the lineage's arcs, from the hovered line in: each node's, on its ring,
  // from its line to the next one out (runs, open, have none), from the flow
  // rather than the lines drawn, which leave out sectors off screen. The
  // hovered item's line: a bundle's in the middle of its sector, an open
  // node's where it meets its ring (an open run has none; see drawnAngle,
  // which makes it and the items it is in ready).
  let out = hovered === null || (hovered >= n && open(hovered)) ? undefined : drawnAngle(drawn, hovered);
  for (let g = hovered === null ? -1 : t.outer[hovered]; g >= 0 && out !== undefined; g = t.outer[g]) {
    if (g >= n) continue;
    // (the root, without a line, meets its children at the centre; a node
    // whose line is left out, ending no further out than `inner`, has no
    // line for its arc to start from: neither has an arc)
    const a = g === 0 || t.ring[g] <= inner ? out : line[g];
    addArc(into(highlights, colorFor(g)), win, radii[t.ring[g]] * R, Math.min(a, out), Math.max(a, out));
    out = a;
  }
  // a run selected, open: on its node's ring, the arc from the node's line
  // across the run's outermost lines (see edgeAngle)
  if (clade !== null && clade >= n && open(clade)) {
    const e0 = edgeAngle(t, clade, drawn, false), e1 = edgeAngle(t, clade, drawn, true);
    const g = parentNode(t, clade), a = line[g];
    if (g >= 0 && t.ring[g] > inner) addArc(into(highlights, colorFor(g)), win, radii[t.ring[g]] * R, Math.min(a, e0, e1), Math.max(a, e0, e1));
  }
  for (const [stroke, width] of ctx ? [[paths, settings.lineWidth], [highlights, settings.hoverWidth]] : []) {
    ctx.lineWidth = width;
    for (const [color, p] of stroke) {
      ctx.strokeStyle = color;
      ctx.stroke(p);
    }
  }
  hits.glow = trace ? all : null;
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

// The rings of the taxa on the way to item h, 1 each: its own (a node's)
// and those of the nodes it is in, and, h not open in the tree as drawn (see
// treeBranches), a bundle, the deepest ring its line reaches;
// with `lines` (its arc pointed at: the lines drawn, see treeBranches), the
// rings its children's lines end on too, or with `clade` (see drawTree),
// those of the lines drawn inside it; none for null.
function ringsOf(t, h, { openAt, p }, lines, clade = null) {
  const on = new Uint8Array(t.rings), n = t.ring.length;
  for (let g = h ?? -1; g >= 0; g = t.outer[g]) if (g < n) on[t.ring[g]] = 1;
  if (h !== null && openAt[h] >= p) on[t.maxRing[h]] = 1;
  if (h !== null && lines) {
    const inside = clade === null ? null : insideOf(t, clade);
    for (const [, , to, x] of lines) if (inside ? inside(x) : parentNode(t, x) === h) on[to] = 1;
  }
  return on;
}
// Whether item h is item s or inside it: in the items' order depth first
// (each item, then its halves' items), at s's place or after it, before the
// first place past the items s holds. The order worked out once per tree,
// kept on it: `first`, each item's place; `end`, the place past its items.
function insideOf(t, s) {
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
function parentNode(t, h) {
  let g = t.outer[h];
  while (g >= t.ring.length) g = t.outer[g];
  return g;
}
// Whether item h, drawn as one line, is a bundle: a run, or a node with
// more than its own line (its line drawn out past its ring).
const bundled = (t, h) => h >= t.ring.length || t.maxRing[h] > t.ring[h];
// The ring item x's point is on: a node's own, a run's where its lines start.
const pointRing = (t, x) => (x < t.ring.length ? t.ring[x] : t.from[x]);
// A rank shown in the tree (with an index, see presentRanks), by name; none:
// undefined.
const shownRank = (name) => presentRanks(data).find((r) => r.name === name && r.index !== undefined);

// Per item, the stretch of the line of its first taxon of rank k, from its
// parent's ring (`from`) to its own (`to`; RANK_NONE: none in it), its
// halves' and a node's children's before it: the taxon's own, or in a
// bundle the one nearest the centre (`k`: the rank); and `on`, the rings its
// taxa are on, 1 each (see ringsOf). Kept for the last rank asked, on the
// tree.
const RANK_NONE = 0x7fff;
function rankRings(t, k) {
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
function addArc(path, win, r, from, to) {
  if (!(r > 0 && r >= win.rMin && r <= win.rMax)) return false;
  const step = Math.sqrt(0.4 / (r * win.k));   // the angle of a chord 0.05 px off
  for (const [a, b] of win.clip(from, to)) {
    const n = Math.max(1, Math.ceil((b - a) / step));
    win.moveTo(path, r, a);
    for (let i = 1; i <= n; i++) win.lineTo(path, r, a + ((b - a) * i) / n);
  }
  return true;
}

// Numbers as the page writes them, 382,386.
const num = new Intl.NumberFormat("en").format;

// Set `el`'s text, every word with a figure in it (a count, a date, an ID)
// in mono, as the ranks' counts (see .num in index.html).
const FIGURES = /([^\s·—()›,;:]*\d(?:[^\s·—()›]*[^\s·—()›,;:.])?)/;
function setText(el, text) {
  el.replaceChildren(...text.split(FIGURES).map((part, i) =>
    i % 2 ? Object.assign(document.createElement("span"), { className: "num", textContent: part }) : part));
  return el;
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
function treeOrder(t) {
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
function treeRoom(t, order, radii) {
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
// gaps from the settings.
function treeFlow(t, { order, openAt, forced, room: { weight } }, p, into) {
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
  }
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
  }
  return into;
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

// The taxa on screen, per rank, each counted on its own however the tree
// draws it, when any of it is in the w × h window, the panels over it or
// not: a node with a line of its own, when some of its line or
// arc (see drawTree) is; one in a bundle, when some of its stretch of the
// bundle's line is, from its parent's ring out to its own (where its own
// line would go, the bundle opened). A run, no taxon, counts none itself. The root has no line: with `root` (its rank
// shown, its children's lines reaching in to the centre) it counts where
// they meet, the centre, is in the window. ringR: each ring's radius on
// screen, in px.
function onScreen(t, hits, w, h, root, ringR) {
  const counts = new Uint32Array(t.atRank.length), n = t.ring.length, seen = new Set();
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
  const lineIn = ({ x0, y0, x1, y1 }) => {
    f0 = 0;
    f1 = 1;
    return bound(x0 - x1, x0) && bound(x1 - x0, w - x0) && bound(y0 - y1, y0) && bound(y1 - y0, h - y0) && f0 <= f1;
  };
  // an arc: an end in the window, or a crossing of a side at its angles
  const { X, Y } = hits;
  const on = (a, a0, a1) => turnFrom(a, a0) <= a1 - a0;
  // sides x = c (the angle's sine (c - X) / r) and y = c (its cosine (Y - c) / r)
  const sides = [[0, true], [w, true], [0, false], [h, false]];
  // whether the arc's point at angle a, on the side, is at its angles and in the window
  const crosses = (r, a, a0, a1, c, vertical) =>
    on(a, a0, a1) && (vertical ? inside(c, Y - r * Math.cos(a)) : inside(X + r * Math.sin(a), c));
  const arcIn = ({ r, a0, a1 }) => {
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
  const add = (hit, isIn) => {
    if (hit.h < n && !seen.has(hit.h) && isIn(hit)) {
      seen.add(hit.h);
      counts[t.rank[hit.h]]++;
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
  const holds = (hit) => {
    if (!lineIn(hit)) return;
    const { h: x, x0, y0, x1, y1 } = hit;
    const r0 = Math.hypot(x0 - X, y0 - Y), r1 = Math.hypot(x1 - X, y1 - Y);
    // (a hair of slack for rounding, a ring on the window's edge counted)
    const ra = r0 + f0 * (r1 - r0) - 1e-6, rb = r0 + f1 * (r1 - r0) + 1e-6;
    if (ra <= ringR[Math.max(t.from[x], root ? 0 : 1)] && rb >= ringR[t.maxRing[x]]) {
      t.tallies ??= new Map();
      let tally = t.tallies.get(x);
      if (!tally) {
        tally = new Uint32Array(counts.length);
        rows(x, (i) => tally[t.rank[i]]++);
        t.tallies.set(x, tally);
      }
      for (let r = 0; r < counts.length; r++) counts[r] += tally[r];
    } else {
      rows(x, (i) => {
        if (ringR[t.ring[i]] >= ra && ringR[t.from[i]] <= rb) counts[t.rank[i]]++;
      });
    }
  };
  for (const hit of hits.lines) {
    if (hit.bundle) holds(hit);
    else add(hit, lineIn);
  }
  for (const hit of hits.arcs) add(hit, arcIn);
  if (root && inside(X, Y)) counts[t.rank[0]]++;
  return counts;
}

// The tree's order (see treeOrder), kept while the tree stays the same; its
// room (see treeRoom), while the rings do too; and how many items are open,
// those whose lines need no more room than the circle has on screen at the
// zoom the tree flows for (`flowZoom`, see zoomAt), and where they go (see
// treeFlow), worked out again only when that many change or the gaps do;
// when the zoom has stayed put (`moveNext`, see zoomAt), with the flow it
// had kept (`prev`) for the tree to move from it (`move`, see treeMove). Returns them, with `deepest`, twice the zoom where every
// item is open.
let kept = {};
// The room on screen for a circle of radius R, in line gaps at the outer
// radius: the circle less its gaps.
const screenRoom = (R) => ((1 - settings.gapShare) * TURN * R) / settings.lineGap;
// How many items are open in `layout` at zoom k, for a circle with `room` on
// screen: as many as need no more than that (at least those that always are).
const openCount = (layout, room, k) => Math.max(layout.forced, below(layout.room.need, room * k) - 1);
// The arrays of a flow of tree t (see treeFlow), of `keys`: per item, but a
// line per node.
const FLOW = ["wt", "a0", "a1", "mid", "edge0", "edge1", "line"];
const newFlow = (t, keys = FLOW) =>
  Object.fromEntries(keys.map((key) => [key, new Float64Array(key === "line" ? t.ring.length : t.lo.length)]));
// The flow of `layout` with its first p items open: its own, as many open,
// else worked out into a spare one, kept on it.
function flowAt(layout, p) {
  if (p === layout.p) return layout.flow;
  return treeFlow(layout.structure, layout, p, (layout.spare ??= newFlow(layout.structure)));
}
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

// The tree part of the way, `e` (0 to 1), from how it flowed (`prev`, with
// pOld items open, its angles turned by `shift` into the view's turn now)
// to how it flows now (pNew open): drawn with the items open in either, each
// line moving from where it was to where it goes, those in one only growing
// out of, or folding into, the bundle that holds them in the other. Into
// `blend`'s arrays, as treeFlow's (see treeBranches), the sectors taking in
// both; each item worked out once it is asked for (`ready`, its parents
// first), so that a frame works out only what it draws, not all that is
// open. Returns them as drawn, as `kept` is: { openAt, p, flow }, p how many
// are open.
function treeMove(t, { openAt, flow, prev, move: { pOld, pNew, shift } }, e, blend) {
  const n = t.ring.length, P = Math.max(pOld, pNew), { from, to, a0, a1, mid, line, done } = blend;
  // (what this frame has worked out: its number in `done`; the root, always
  // open, needs nothing)
  const frame = ++blend.frame;
  done[0] = frame;
  // half c of h, open in P: where it was (or where h's bundle was) and goes
  const half = (h, c) => {
    const inOld = openAt[h] < pOld, inNew = openAt[h] < pNew;
    const o = inOld ? prev.mid[c] + shift : from[h], m = inNew ? flow.mid[c] : to[h];
    from[c] = o;
    to[c] = m;
    mid[c] = o + (m - o) * e;
    a0[c] = Math.min(inOld ? prev.a0[c] + shift : o, inNew ? flow.a0[c] : m);
    a1[c] = Math.max(inOld ? prev.a1[c] + shift : o, inNew ? flow.a1[c] : m);
    if (c < n && openAt[c] < P) {
      const lo = openAt[c] < pOld ? prev.line[c] + shift : o, ln = openAt[c] < pNew ? flow.line[c] : m;
      line[c] = lo + (ln - lo) * e;
    }
    done[c] = frame;
  };
  blend.ready = (c) => {
    if (done[c] === frame) return;
    blend.ready(t.outer[c]);
    half(t.outer[c], c);
  };
  return { openAt, p: P, flow: blend };
}
const MOVE_TIME = 350;   // ms, of the tree moving to how it flows again
// (slow at both ends)
const ease = (e) => (e < 0.5 ? 4 * e * e * e : 1 - (2 - 2 * e) ** 3 / 2);

// Zoom and pan: screen = world * k + (x, y). Lines keep their on-screen width
// at any zoom, so zooming in separates them instead of thickening them, and
// so does the line gap, so zooming in splits bundles into finer branches.
// rot: the turn of the tree on screen, clockwise, with which the tree,
// flowing again for a new zoom, keeps the taxon under the pointer in place.
const view = { k: 1, x: 0, y: 0, rot: 0 };
let deepest = 0;   // twice the zoom where every taxon has a line of its own (see maxZoom)

// The part of the plane in the window, around the circle's centre (cx, cy),
// in world px: from rMin to rMax away from the centre and, when the centre
// is off screen, at angles from aMin over aSpan (radians clockwise from the
// top; the whole turn otherwise). `spans(start, end)`: whether the angles
// from start to end meet the window's; `clip(start, end)`: the parts that
// do; `meets(r0, r1, start, end)`: whether the band from r0 to r1 from the
// centre, at those angles, meets the window. `moveTo(path, r, a)` and
// `lineTo(path, r, a)`: to where r from the centre at angle a is on screen,
// in screen px: X + k r sin(a + rot), Y - k r cos(a + rot), (X, Y) the
// centre on screen, k the zoom and rot the view's turn. Angles are the
// tree's, the turn left out. The tree is drawn from these points, worked out in double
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
    aMin = mid + Math.min(...off) - view.rot;
    aSpan = Math.max(...off) - Math.min(...off);
  }
  const fromMin = (a) => turnFrom(a, aMin);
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
  const k = view.k, X = k * cx + view.x, Y = k * cy + view.y, rot = view.rot;
  const moveTo = (path, r, a) => path.moveTo(X + k * r * Math.sin(a + rot), Y - k * r * Math.cos(a + rot));
  const lineTo = (path, r, a) => path.lineTo(X + k * r * Math.sin(a + rot), Y - k * r * Math.cos(a + rot));
  return { rMin, rMax, spans, clip, meets, moveTo, lineTo, k, X, Y, rot };
}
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

// The glow (see settings.showGlow), as of a screen lit from behind: the
// tree's band, from the ring its lines start on to the rim (`band`: the
// centre on screen, X and Y, and their radii, r0 and r1, in screen px),
// tinted behind its lines with their colors, behind all that is drawn in
// `ctx`, as far as w × h. It tints with what the lines stand for, not with
// their colors mixed, so that it shows no color the legend lacks: `tint`
// gives each line color's class (see draw), a category or, with `ramp`, a
// date's step on that ramp (see dateScale), and with `hues`, each
// category's hue; a color it lacks (grey, black) stands for none. The
// lines, `strokes` (see drawTree), are drawn on a grid of cells a few px
// wide, a line's width each, class by class, and how much of each cell they
// cover blurred (three passes of a box blur, nearly a Gaussian), glowBlur
// wide, so that the tint shades from one part of the tree to the next: a
// category's, the hue of the one that covers most round it; a date's, the
// ramp's hue at the dates' mean. Its chroma, as far as the lines round it
// agree (none where a third of them or fewer are of one category, or where
// two thirds stand for none; less as the dates spread), so that where they are mixed it
// goes grey, as their lines, and fainter (GLOW_GREY of its opacity where
// grey); its lightness always theme.glowL, apart enough from the lines' for
// any to stand out on it: light by day, dark by night. Its opacity, how many lines there are nearer it, GLOW_NEAR of
// glowBlur (all where they are dense, as settings.glowOpacity, little where
// one is alone), fading out over as far past the band's edges. The grid, drawn over the window, smooths out
// between cells. Without `paths` (null), the grid of the last drawing is
// drawn again.
const GLOW_NEAR = 0.25;
const GLOW_C = 0.07;   // the tint's OKLCH chroma where the lines agree
const GLOW_GREY = 0.4;
const glowGrid = document.createElement("canvas");
const glowCtx = glowGrid.getContext("2d", { willReadFrequently: true });
// its grid's arrays, kept from one frame to the next while the grid and the
// classes stay as many: { key, cover, across, image, used: the covers last
// written, to clear }
let glowKept = null;
// what the last glow was drawn from (see draw)
let glowLast = {};
function drawGlow(ctx, paths, w, h, band, tint) {
  // cells half the nearer blur, so it spans two of them, from 2 to 8 px
  const blur = settings.glowBlur, near = blur * GLOW_NEAR, S = Math.max(2, Math.min(8, Math.round(near / 2)));
  const gw = Math.ceil(w / S), gh = Math.ceil(h / S);
  if (paths) glowOn(paths, gw, gh, S, blur, near, band, tint);
  ctx.save();
  ctx.globalCompositeOperation = "destination-over";
  ctx.globalAlpha = settings.glowOpacity;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(glowGrid, 0, 0, gw * S, gh * S);
  ctx.restore();
}
// (the grid, gw × gh cells of S px, worked out from `paths`)
function glowOn(paths, gw, gh, S, blur, near, band, { classes, hues, ramp }) {
  const n = gw * gh;
  if (glowGrid.width !== gw || glowGrid.height !== gh) [glowGrid.width, glowGrid.height] = [gw, gh];
  const g = glowCtx;
  // the paths by class (-1: none)
  const byClass = new Map();
  for (const [color, p] of paths) {
    const k = classes.get(color) ?? -1;
    if (!byClass.has(k)) byClass.set(k, []);
    byClass.get(k).push(p);
  }
  // how much of each cell the lines cover: per category, or of the dates,
  // all of them, times their step and its square (for their mean and
  // spread); then of none; then of any, to blur nearer. A cover no line
  // writes stays empty, and is neither cleared, blurred nor compared.
  const K = ramp ? 3 : hues.length, NONE = K, ANY = K + 1, key = `${gw}×${gh}×${K}`;
  if (glowKept?.key !== key) {
    glowKept = { key, cover: Array.from({ length: K + 2 }, () => new Float32Array(n)), across: new Float32Array(n),
      image: g.createImageData(gw, gh), used: new Uint8Array(K + 2) };
  }
  const { cover, across, image, used } = glowKept;
  for (let c = 0; c < K + 2; c++) if (used[c]) cover[c].fill(0);
  used.fill(0);
  g.lineWidth = S;
  for (const [k, paths] of byClass) {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, gw, gh);
    g.setTransform(1 / S, 0, 0, 1 / S, 0, 0);
    for (const p of paths) g.stroke(p);
    const px = g.getImageData(0, 0, gw, gh).data;
    let any = false;
    for (let i = 0; i < n; i++) {
      const a = px[4 * i + 3] / 255;
      if (a === 0) continue;
      any = true;
      cover[ANY][i] += a;
      if (k < 0) cover[NONE][i] += a;
      else if (!ramp) cover[k][i] += a;
      else {
        cover[0][i] += a;
        cover[1][i] += a * k;
        cover[2][i] += a * k * k;
      }
    }
    if (!any) continue;
    used[ANY] = 1;
    if (k < 0) used[NONE] = 1;
    else if (!ramp) used[k] = 1;
    else used[0] = used[1] = used[2] = 1;
  }
  // (three passes of radius r: a standard deviation of about r cells)
  const wide = Math.max(1, Math.round(blur / S)), close = Math.max(1, Math.round(near / S));
  cover.forEach((v, c) => {
    if (used[c]) for (let pass = 0; pass < 3; pass++) boxBlur(v, across, gw, gh, c < ANY ? wide : close);
  });
  // (the categories with lines, in order: the others cover nothing, so are
  // never the most covered, or, all covering nothing, give no color either)
  const shown = [];
  for (let k = 0; k < (ramp ? 0 : K); k++) if (used[k]) shown.push(k);
  // (how far into the band a point at radius r is, 0 to 1 over `near` past its edges)
  const fade = (d) => Math.min(1, Math.max(0, 1 + d / near));
  const agree = (share) => Math.max(0, (3 * share - 1) / 2);
  const px = image.data, rgb = [0, 0, 0];
  px.fill(0);
  for (let y = 0, i = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++, i++) {
      const r = Math.hypot((x + 0.5) * S - band.X, (y + 0.5) * S - band.Y);
      const alpha = Math.min(1, cover[ANY][i]) * fade(r - band.r0) * fade(band.r1 - r);
      if (alpha <= 0) continue;
      let hue = 0, chroma = 0;
      if (ramp) {
        const dated = cover[0][i], last = DATE_STEPS - 1;
        if (dated > 0) {
          const mean = cover[1][i] / dated, spread = Math.sqrt(Math.max(0, cover[2][i] / dated - mean * mean)) / last;
          hue = ramp[0][2] + (ramp[1][2] - ramp[0][2]) * (mean / last);
          chroma = agree(dated / (dated + cover[NONE][i])) * Math.max(0, 1 - 2 * spread);
        }
      } else {
        let best = -1, all = cover[NONE][i];
        for (const k of shown) {
          all += cover[k][i];
          if (best < 0 || cover[k][i] > cover[best][i]) best = k;
        }
        if (all > 0 && best >= 0) [hue, chroma] = [hues[best], agree(cover[best][i] / all)];
      }
      oklchRgb(theme.glowL, GLOW_C * chroma, hue, rgb);
      px[4 * i] = rgb[0];
      px[4 * i + 1] = rgb[1];
      px[4 * i + 2] = rgb[2];
      px[4 * i + 3] = 255 * alpha * (GLOW_GREY + (1 - GLOW_GREY) * chroma);
    }
  }
  g.putImageData(image, 0, 0);
}
// One pass of a box blur 2r + 1 cells wide over v, a w × h grid, across
// (into `across`) then down (back into v), the cells past the edges as those
// on them.
function boxBlur(v, across, w, h, r) {
  const k = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = v[row] * (r + 1);
    for (let x = 1; x <= r; x++) sum += v[row + Math.min(x, w - 1)];
    for (let x = 0; x < w; x++) {
      across[row + x] = sum * k;
      sum += v[row + Math.min(x + r + 1, w - 1)] - v[row + Math.max(x - r, 0)];
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = across[x] * (r + 1);
    for (let y = 1; y <= r; y++) sum += across[Math.min(y, h - 1) * w + x];
    for (let y = 0; y < h; y++) {
      v[y * w + x] = sum * k;
      sum += across[Math.min(y + r + 1, h - 1) * w + x] - across[Math.max(y - r, 0) * w + x];
    }
  }
}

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
  // the branches at this zoom, walked only where some of them may show, for
  // the tree or its glow
  const seen = (from, to, start, end) => win.meets(radii[from] * R, radii[to] * R, start, end);
  const glowing = glowShown();
  const branches = settings.showTree || glowing ? treeBranches(structure, drawn, seen) : null;

  // what stands out: a rank's taxa's lines (see rankRings; none for a rank
  // hidden) or an item's lineage, and the rings they are on (see ringsOf),
  // which stand out too, 1 each
  const k = focus?.rank === undefined ? null : shownRank(focus.rank)?.index ?? null;
  const near = k === null ? null : rankRings(structure, k), item = focus?.hit ?? null;
  const clade = focus?.clade ? focus.x : null;
  const marked = near?.on ?? ringsOf(structure, item?.h ?? null, drawn, focus?.arc || clade !== null ? branches?.lines : null, clade);
  // a ring's color, black at its opacity, marked or not; either, the lines'
  // width
  const rankColor = (mark) => `rgba(${theme.ring}, ${mark === 1 ? settings.markOpacity : settings.ringOpacity})`;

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
  // (and for the glow, each color's class: a category, with its hue, or a
  // date's step on its ramp; see drawGlow)
  let colorOf = null, tint = null;
  const categories = (colors) => ({ classes: new Map(colors.map((c, k) => [c, k])), hues: colors.map(hueOf) });
  if (settings.colors === "groups") {
    colorOf = (h) => groupColors[structure.group[h]] ?? theme.ink;
    tint = categories(GROUP_PALETTE);
  } else if (traitShown()) {
    const kind = settings.colors, colors = data.inf[kind].map((name) => TRAIT_COLORS[kind][name] ?? OTHER_GREY);
    const { top, share } = treeTraits(structure, kind);
    colorOf = (h) => (top[h] >= colors.length ? OTHER_GREY : share[h] >= settings.majority ? colors[top[h]] : theme.mixed);
    tint = categories(Object.values(TRAIT_COLORS[kind]));
  } else if (dateShown()) {
    const day = treeDates(structure, settings.colors), { step, colors } = dateScale(settings.colors);
    colorOf = (h) => (day[h] ? colors[step[day[h]]] : OTHER_GREY);
    tint = { classes: new Map(colors.map((c, i) => [c, i])), ramp: DATES[settings.colors].years ? YEAR_RAMP : DATE_RAMP };
  }
  if (settings.showTree || glowing) {
    // the root's rank hidden, its lines from the centre are left out: the
    // others start at the first ring, leaving the middle empty. (The tree
    // hidden, it is only traced, for its glow, and not pointed at.)
    const inner = allRanks[0].hidden ? 1 : 0;
    // the glow, drawn from all the lines whatever stands out, kept while
    // what it is drawn from stays the same, the tree not moving: pointing
    // and selecting redraw only the tree
    const glowAs = glowing && drawn === layout
      ? JSON.stringify([view, w, h, radii, layout.p, layout.share, settings], (key, v) => (v instanceof Set ? [...v] : v)) : null;
    const fresh = glowing && (glowAs === null || glowAs !== glowLast.as || glowLast.structure !== structure);
    const traced = drawTree(settings.showTree ? ctx : null, structure, branches, drawn, R, radii, colorOf, win, inner, item?.h ?? null, focus?.arc === true, near, clade, fresh);
    treeHits = settings.showTree ? traced : null;
    if (glowing) drawGlow(ctx, traced.glow, w, h, { X: win.X, Y: win.Y, r0: radii[inner] * R * win.k, r1: radii[radii.length - 1] * R * win.k }, tint);
    glowLast = { as: glowAs, structure };
  } else treeHits = null;

  // the taxa on screen, per ring (null: no tree drawn, none), for the line
  // over the circle
  const shownCounts = treeHits && onScreen(structure, treeHits, w, h, !allRanks[0].hidden, radii.map((r) => r * R * win.k));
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

// Which panels the viewer folded or unfolded, by title, kept in this browser
// (none kept: each as it is at first).
const FOLDS = "wfo-folds";
let folds = {};
try {
  const kept = JSON.parse(localStorage.getItem(FOLDS));
  if (kept && typeof kept === "object") folds = kept;
} catch {}
// Give `panel` its title, which folds the panel to it, or unfolds it, when
// clicked, as the sign after it does; folded at first with `folded`, unless
// the viewer last left it otherwise. Unfolding it folds the others in its
// column, so that one is open at a time: they at once, so that its title
// does not slide along as they fold, only what it holds.
function foldable(panel, title, folded = false) {
  const header = document.createElement("header");
  header.append(Object.assign(document.createElement("h1"), { textContent: title }),
    Object.assign(document.createElement("button"), { type: "button", className: "fold" }));
  panel.dataset.title = title;
  panel.prepend(header);
  fold(panel, folds[title] ?? folded);
  header.addEventListener("click", () => {
    if (!panel.classList.contains("folded")) fold(panel, true);
    else {
      for (const other of panel.parentElement.children) if (other !== panel && other.dataset.title) fold(other, true, true);
      fold(panel, false);
    }
    try { localStorage.setItem(FOLDS, JSON.stringify(folds)); } catch {}
  });
}
// Fold foldable `panel` to its title, or unfold it, its sign saying so; with
// `snap`, at once rather than sliding (see index.html).
function fold(panel, folded, snap = false) {
  const title = panel.dataset.title, sign = panel.querySelector("header .fold");
  panel.classList.toggle("snap", snap);
  panel.classList.toggle("folded", folded);
  sign.textContent = folded ? "+" : "−";
  sign.setAttribute("aria-expanded", String(!folded));
  sign.title = `${folded ? "show" : "hide"} ${title.toLowerCase()}`;
  folds[title] = folded;
}

// The settings' panels, one under another in `column`, one per section of
// `controls` (see CONTROLS), each with one row per control; each change saves
// them all as the defaults.
// lists: the names a `hides` control draws on, e.g. { groups: [...] }
// onChange: called after each change, the panels' checkboxes ticked again.
// Returns a function that ticks them again after a change made elsewhere.
function buildControls(column, controls, onChange, lists) {
  let section;   // where the next row goes
  const syncs = [];         // checkboxes that follow settings changed elsewhere
  const refresh = () => { for (const sync of syncs) sync(); };
  const changed = () => { refresh(); onChange(); saveSettings(); };
  // a list's choice: its button (an input of `type`) before its text
  const choice = (list, type, text) => {
    const label = document.createElement("label"), box = Object.assign(document.createElement("input"), { type });
    label.append(box, text);
    list.append(label);
    return [box, label];
  };
  for (const c of controls) {
    if (c.section) {
      const panel = Object.assign(document.createElement("div"), { className: "panel" });
      section = document.createElement("section");
      panel.append(section);
      foldable(panel, c.section, c.folded);
      column.append(panel);
    }
    if (c.holds) {
      section.append(document.getElementById(c.holds));
      continue;
    }
    // kind: "check" (the box before its label), "slider" or "list" (the label
    // above its choices)
    let input, output, kind = "list";
    if (c.options || c.hides || c.legend || c.ramp) input = Object.assign(document.createElement("span"), { className: "choices" });
    if (c.ramp) {
      // the ramp, three ticks under it (left, middle, right), the first,
      // middle (half the taxa before) and last years under them, then grey
      // for none
      const bar = Object.assign(document.createElement("span"), { className: "ramp" });
      const ends = Object.assign(document.createElement("span"), { className: "ends" });
      const none = Object.assign(document.createElement("span"), { textContent: "no date known", style: `color: ${OTHER_GREY}` });
      input.append(bar, ends, none);
      syncs.push(() => {
        const dates = lists[c.ramp][settings.colors];
        none.textContent = DATES[settings.colors]?.years ? "no year known" : "no date known";
        if (!dates) return;
        bar.style.background = `linear-gradient(to right, ${dates.colors.join(", ")})`;
        ends.replaceChildren(...dates.labels.map((y) => setText(document.createElement("span"), String(y))));
      });
    } else if (c.legend) {
      // each name in its color, a line to it
      // (in its own text color, if it has one)
      for (const [name, color, text = color] of lists[c.legend]) {
        input.append(Object.assign(document.createElement("span"), { textContent: name, style: `color: ${text}` }));
      }
    } else if (c.options) {
      // all the choices in view, one radio button each
      for (const [value, text] of c.options) {
        const [radio] = choice(input, "radio", text);
        Object.assign(radio, { name: c.key, value, checked: settings[c.key] === value });
        radio.addEventListener("change", () => { settings[c.key] = value; changed(); });
      }
    } else if (c.hides) {
      // one checkbox per name, all in view; the last one ticked stays ticked
      lists[c.hides].forEach((name, i) => {
        const [box, label] = choice(input, "checkbox", name);
        box.checked = !settings[c.key].has(name);
        box.addEventListener("change", () => {
          const others = lists[c.hides].filter((other) => other !== name);
          if (!box.checked && others.every((other) => settings[c.key].has(other))) { box.checked = true; return; }
          // (shown, ticked: out of the Set of the hidden)
          settings[c.key][box.checked ? "delete" : "add"](name);
          changed();
        });
        if (lists.colors?.[c.hides]) {
          // the name in the group's color while the groups are colored (grey
          // when unticked, as any)
          const color = lists.colors[c.hides][i];
          syncs.push(() => (label.style.color = settings.colors === "groups" && box.checked ? color : ""));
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
        // with zero, the first step is 0 and the log scale starts one step above it
        const lo = c.zero ? 1 : 0;
        toValue = (s) => (s < lo ? 0 : Number((c.min * Math.exp(((s - lo) / (LOG_STEPS - lo)) * ratio)).toFixed(1)));
        const s = settings[c.key] <= 0 && c.zero ? 0 : Math.round(lo + (Math.log(settings[c.key] / c.min) / ratio) * (LOG_STEPS - lo));
        Object.assign(input, { min: 0, max: LOG_STEPS, step: 1, value: s });
      } else {
        Object.assign(input, { min: c.min, max: c.max, step: c.step, value: settings[c.key] });
      }
      output = document.createElement("output");
      const digits = c.log ? 1 : Math.max(0, -Math.floor(Math.log10(c.step) + 1e-9));
      output.value = settings[c.key].toFixed(digits);
      input.addEventListener("input", () => {
        settings[c.key] = toValue(Number(input.value));
        output.value = settings[c.key].toFixed(digits);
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
    if (c.when) {
      syncs.push(() => {
        if (c.hide) row.hidden = !c.when();
        else {
          input.disabled = !c.when();
          row.classList.toggle("off", input.disabled);
        }
      });
    }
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
    const response = await fetch(SETTINGS);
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

// Save the current settings as the page's defaults, through the dev server
// (see vite.config.js), once they have stopped changing for a moment (a
// slider changes them as it is dragged). Without it (a built page, on a
// static host), they are not saved.
let saving;
function saveSettings() {
  clearTimeout(saving);
  saving = setTimeout(() => {
    // the Sets as arrays
    const json = JSON.stringify(settings, (key, value) => (value instanceof Set ? [...value] : value), 2);
    fetch("/settings", { method: "POST", body: json, headers: { "Content-Type": "application/json" } }).catch(() => {});
  }, 500);
}

const [, data] = await Promise.all([loadSettings(), load()]);
// the taxa's names, one line per row with their WFO IDs, authorship,
// publication, basionyms and links (see web_export.py and field), for
// pointing at the tree:
// fetched after the rest, so as not to hold up the first drawing, and until
// then left out
let names = null;
// (gzipped, unless a server already unzipped it on the way)
fetch(DATA.txt).then((r) => r.arrayBuffer())
  .then((buf) => {
    const bytes = new Uint8Array(buf), zipped = bytes[0] === 0x1f && bytes[1] === 0x8b;
    return zipped ? new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).text()
      : new TextDecoder().decode(bytes);
  })
  .then((text) => { names = text.split("\n"); shown = null; pointAt(); searchReady(); }, () => {});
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
// Day or night, as settings.night says (index.html starts as the system is,
// before the settings load).
function showTheme() {
  const name = settings.night ? "dark" : "light";
  document.documentElement.dataset.theme = name;
  theme = THEMES[name];
}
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
// opens it (see drawTree).
function taxon(x, arc, clade = false) {
  return { x, node: x < structure.ring.length ? x : parentNode(structure, x), hit: drawnHit(x), arc, clade };
}
// whether a and b, as `selected`, are the same (both null too): the same
// rank, or the same item drawn, by its arc or not
const same = (a, b) => a === b || (a !== null && b !== null
  && (a.rank !== undefined ? a.rank === b.rank : a.hit.h === b.hit?.h && a.arc === b.arc));
// (the field giving up what is typed for it: see showField)
function select(thing) {
  selected = thing;
  typing = false;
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
  const changed = !same(now, focus);
  // (a copy, as the taxon selected changes its hit with the zoom)
  focus = now && { ...now };
  if (changed) update();
  // A rank shown, or a taxon: the one picked in the search (even while in a
  // bundle) or clicked, or pointed at, or for a run, its node (-1: none);
  // when the line drawn is a bundle, what that line stands for (see drawnAs;
  // else its own line).
  const rank = now?.rank === undefined ? undefined : shownRank(now.rank);
  const t = structure, n = t.ring.length, { h, bundle } = now?.hit ?? {};
  let x = rank || !now?.hit ? -1 : now.x;
  if (x >= n) x = parentNode(t, x);
  // its name in the field: what is selected held, what is pointed at greyed
  const full = now !== null && now === selected, name = rank ? rank.name : x >= 0 ? field(x, 0) : "";
  [held, hint] = full ? [name, ""] : ["", name];
  showField();
  // under it, all of what is selected (a rank's on the tree, its taxa on
  // screen as they were drawn); nothing while it is only pointed at
  const key = !full || (!rank && x < 0) ? null
    : rank ? `${rank.name} ${structureOf} ${screenCounts?.[rank.index]}` : `${x} ${h} ${bundle}`;
  if (key === shown) return;
  shown = key;
  inspector.hidden = key === null;
  if (key === null) return inspectorLines.replaceChildren();
  // each line its label, then its text (two cells of the inspector's grid)
  const cells = [];
  const lines = (list) => {
    for (let [label, text, className, href] of list) {
      // (nothing to say: the placeholder, unlinked)
      if (!text.length) [text, className, href] = [NONE, "none", null];
      // (a link to a taxon, by its row: picking it, as in the search)
      const link = (text, href) => {
        if (typeof href !== "number") return setText(Object.assign(document.createElement("a"), { href, target: "_blank", rel: "noopener" }), text);
        const a = setText(Object.assign(document.createElement("a"), { href: "#" }), text);
        a.addEventListener("click", (e) => { e.preventDefault(); pick(href); });
        return a;
      };
      let value;
      // a list, one item per line, each its text, or [text, page or row] linked
      if (Array.isArray(text)) {
        value = document.createElement("div");
        value.append(...text.map((item) => (Array.isArray(item) ? link(...item) : setText(document.createElement("div"), item))));
      } else value = href ? link(text, href) : setText(document.createElement("div"), text);
      value.className = className;
      if (Array.isArray(text)) value.classList.add("items");
      cells.push(Object.assign(document.createElement("div"), { textContent: label, className: "label" }), value);
    }
  };
  lines(rank ? rankLines(rank) : taxonLines(x, bundle || h !== x ? drawnAs(x, h) : "its own line"));
  inspectorLines.replaceChildren(...cells);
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
// and the line drawn for x (its own, or its bundle's) out to x's ring; from
// the first item whose line is drawn (see settings.showRoot); with `clade`
// (a bundle selected), its sector too, out to its deepest ring, or, still in
// a bundle, its line out there. Each flow worked out once (see flowAt).
function pathBox(layout, x, A, radii, clade = false) {
  const t = structure, n = t.ring.length, { openAt } = layout;
  // (the root, its rank hidden, at the centre)
  const at = (ring) => (ring < 0 ? 0 : radii[ring]);
  const boxes = new Map(), rx = at(pointRing(t, x));
  // the nodes x is in, and x, from the root
  const chain = [];
  for (let g = x; g >= 0; g = t.outer[g]) if (g < n || g === x) chain.unshift(g);
  return (p) => {
    if (boxes.has(p)) return boxes.get(p);
    const flow = flowAt(layout, p), drawn = { openAt, p, flow };
    const d = drawnIn(openAt, p, x), turn = A - drawnAngle(drawn, d);
    const ox = rx * Math.sin(A), oy = -rx * Math.cos(A), b = newBox();
    // (the lines from the centre drawn only with the root's rank, see
    // settings.showRoot; the root, and its children's when not, starting
    // nothing)
    const hidden = (g) => !g || (!settings.showRoot && at(t.from[g]) === 0);
    const radial = (r0, r1, a) => {
      for (const r of r0 > 0 || settings.showRoot ? [r0, r1] : [r1]) boxAdd(b, r * Math.sin(a) - ox, -r * Math.cos(a) - oy);
    };
    for (let i = 0; i < chain.length; i++) {
      const g = chain[i];
      if (g === d || openAt[g] >= p) break;
      if (hidden(g)) continue;
      const a = flow.line[g] + turn, r = at(t.ring[g]);
      radial(at(t.from[g]), r, a);
      // (on to the next node open, or the line drawn for x)
      const next = chain[i + 1];
      const c = drawnAngle(drawn, next === undefined || next === d || openAt[next] < p ? next ?? g : d) + turn;
      boxArc(b, r, a, c, ox, oy);
    }
    radial(at(t.from[d]), rx, A);
    if (clade) {
      const r1 = at(t.maxRing[x]);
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
// ring it starts from to its own, and over its children the arc of one
// open. Each flow worked out once (see flowAt).
function rankBox(layout, r, radii) {
  const t = structure, { openAt } = layout;
  // (the lines from the centre drawn only with the root's rank)
  const at = (ring) => (ring < 0 ? 0 : radii[ring]);
  const boxes = new Map();
  return (p) => {
    if (boxes.has(p)) return boxes.get(p);
    const flow = flowAt(layout, p);
    const drawn = { openAt, p, flow }, b = newBox(), turn = view.rot;
    for (const i of t.atRank[r]) {
      const h = drawnIn(openAt, p, i), a = drawnAngle(drawn, h) + turn, r1 = at(t.ring[i]), r0 = at(t.from[i]);
      for (const rr of r0 > 0 || settings.showRoot ? [r0, r1] : [r1]) boxAdd(b, rr * Math.sin(a), -rr * Math.cos(a));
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
// What line h, drawn for taxon x (see drawnHit), stands for, when a bundle:
// a run, some of its node's children, the node named unless x; x's clade,
// its children; another taxon's clade x is in.
function drawnAs(x, h) {
  const t = structure, n = t.ring.length;
  if (h >= n) {
    // (a run can sit in another: up to the node)
    const p = parentNode(t, h), held = t.runEnd[h - n] - t.runFirst[h - n];
    return `one line for ${num(held)} of ${num(t.first[p + 1] - t.first[p])} children${p === x ? "" : ` of ${field(p, 0)}`}`;
  }
  if (h === x) {
    const kids = t.first[h + 1] - t.first[h];
    return `one line for its ${kids === 1 ? "child" : `${num(kids)} children`}`;
  }
  return `part of the line of ${field(h, 0)}`;
}

// The angle in the tree of drawn item h in `layout` (see layoutOf; or as
// drawn while the tree moves, see treeMove): of its line, a taxon open, or
// of its bundle's middle.
function drawnAngle({ openAt, p, flow }, h) {
  flow.ready?.(h);
  return h < structure.ring.length && openAt[h] < p ? flow.line[h] : flow.mid[h];
}
// (of the line drawn for taxon x, as the tree flows: see drawnHit)
const drawnAngleOf = (x) => drawnAngle(kept, drawnHit(x).h);

// The line or arc of the last drawing (see drawTree) nearest (x, y), in
// screen px, if within HOVER_REACH of it or half a line gap, whichever is
// further: the line gap keeps lines that far apart (null: none).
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
  return best;
}

// What the inspector says of taxon h, one line each, [label, text, class,
// link (if any)], the text a list for one item per line, each its text or
// [text, page] linked, those that fit on one first: its authorship (its name in
// the search's field, see pointAt); its WFO ID, linked; its pages elsewhere, IPNI's and POWO's (or a checklist's),
// as links; its rank, its status only when not Valid,
// as nearly all are; the year its name was published (see web_export.py);
// when WFO added and last changed it; `as`, what the
// line drawn for it stands for. Then its lineage, the shown taxa it is in,
// from the centre out; its counts (the species, tips and accepted taxa in
// its clade, its children shown, the synonyms of its own name); its biomes
// and continents (see traitLine); where its name was published (its
// basionym left out, so rarely known); who curates it. Every line always,
// its text empty where there is nothing to say (see NONE); without the
// names yet (see `names`), only what the binary has.
function taxonLines(h, as) {
  const t = structure, n = t.ring.length, { inf, level, n_leaves, n_species, n_synonyms, status, source } = data;
  const date = (d) => (d ? new Date(d * 86400000).toISOString().slice(0, 10) : "");
  const lines = [];
  const plural = (count, one, many) => `${num(count)} ${count === 1 ? one : many}`;
  // the shown taxa x is in, from the centre out, and x
  const lineage = (x) => {
    const path = [];
    for (let g = x; g >= 0; g = t.outer[g]) if (g < n) path.push(field(g, 0));
    return path.reverse().filter(Boolean);
  };
  lines.push(["authorship", field(h, 2), ""]);
  // its WFO ID, linking to WFO's page; then its pages elsewhere, each
  // named: IPNI's (by the IPNI ID), and the one WFO refers to, Kew's Plants
  // of the World Online for most (by the IPNI ID too) or a checklist's site
  const id = field(h, 1), ipni = field(h, 5), page = field(h, 6), links = [];
  lines.push(["WFO ID", id, "id", `https://www.worldfloraonline.org/taxon/${id}`]);
  if (ipni) links.push(["IPNI", `https://www.ipni.org/n/${ipni}`]);
  if (page === "*" && ipni) links.push(["POWO", `https://powo.science.kew.org/taxon/urn:lsid:ipni.org:names:${ipni}`]);
  else if (/^https?:\/\//.test(page)) {
    const site = new URL(page).hostname.replace(/^www\./, "");
    links.push([site === "powo.science.kew.org" ? "POWO" : site, page]);
  }
  lines.push(["links", links, ""]);
  const named = inf.statuses[status[h]];
  lines.push(["rank", [inf.ranks[level[h]], named !== "Valid" && named].filter(Boolean), ""]);
  lines.push(["year", data.year[h] ? String(data.year[h]) : "", "id"]);
  lines.push(["added", date(data.created[h]), "id"]);
  lines.push(["changed", date(data.modified[h]), "id"]);
  // (what the line drawn for it stands for, see pointAt)
  lines.push(["drawn as", as, ""]);
  // then those that can take more than a line
  lines.push(["lineage", t.outer[h] >= 0 ? lineage(t.outer[h]) : [], "lineage"]);
  const below = t.end[h] - h - 1, kids = t.first[h + 1] - t.first[h], counts = [];
  if (below > 0) {
    counts.push(`${num(n_species[h])} species`, plural(n_leaves[h], "tip", "tips"), plural(below, "taxon", "taxa") + " below");
  }
  if (kids > 0) counts.push(plural(kids, "child", "children") + " shown");
  if (n_synonyms[h] > 0) counts.push(plural(n_synonyms[h], "synonym", "synonyms"));
  lines.push(["counts", counts, "counts"]);
  lines.push(["biome", traitLine("biomes", h), ""]);
  lines.push(["continents", traitLine("continents", h), ""]);
  lines.push(["published", field(h, 3), "published"]);
  lines.push(["curator", inf.sources[source[h]] ?? "", "id"]);
  return lines;
}

// What the inspector says of a rank shown (see presentRanks), one line each
// as of a taxon (see taxonLines; its name in the search's field): its taxa
// in the tree, of WFO's;
// those on screen (see onScreen); their major groups, most first, each with
// its share, the first three and how many more; their children shown, the
// median and the most, whose; the largest, by tips in the tree, the first
// RANK_LARGEST, each a link that selects it (see pick); the years their names
// were published, and when WFO added and last changed them: the first,
// median and last known. Worked out once per rank and tree, but the taxa on
// screen.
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
      // (the largest kept in order, tips most first)
      if (largest.length < RANK_LARGEST || t.tips[x] > t.tips[largest[largest.length - 1]]) {
        largest.push(x);
        largest.sort((a, b) => t.tips[b] - t.tips[a] || a - b);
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
  lines.push(["taxa", taxa.length === rank.count ? `${num(taxa.length)} in the tree, all of WFO's`
    : `${num(taxa.length)} in the tree, of ${num(rank.count)} in WFO`, "counts"]);
  lines.push(["on screen", screenCounts ? num(screenCounts[k]) : "", "counts"]);
  const order = [...groups.keys()].filter((g) => groups[g] > 0).sort((a, b) => groups[b] - groups[a]);
  const share = (g) => `${g === inf.no_group ? "no group" : inf.groups[g]} ${Math.round((100 * groups[g]) / taxa.length)}%`;
  lines.push(["groups", [...order.slice(0, 3).map(share), ...(order.length > 3 ? [`${order.length - 3} more`] : [])], ""]);
  lines.push(["children", mostKids ? [`median ${num(median)}`, `most ${num(mostKids)}, ${field(mostOf, 0)}`] : [], "counts"]);
  lines.push(["largest", largest.filter((x) => t.tips[x] > 1).map((x) => [`${field(x, 0) || "–"} (${num(t.tips[x])})`, x]), "lineage"]);
  for (const [label, kind] of [["year", "published"], ["added", "added"], ["changed", "changed"]]) {
    const known = dates[kind], as = DATES[kind].years ? String : day;
    lines.push([label, known.length ? [`${as(known[0])} – ${as(known[known.length - 1])}`, `median ${as(known[known.length >> 1])}`] : [], "id"]);
  }
  return lines;
}

// The values of TRAITS[kind] of item h's species (see speciesTallies), most
// first, each with its share of the species with any, the first three and
// how many more, then how many species have any, one item each (see
// taxonLines): "wet tropical 72%", "temperate 20%", "1 more, of 1,234
// species" (with a mask, a species counted in each of its own, the shares
// may add up to more than 100%). A single species, its own; a taxon below
// one, its species'; none for none.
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
  const share = (k) => `${inf[kind][k]} ${Math.round((100 * tally[k]) / all)}%`;
  return [...order.slice(0, 3).map(share), `${order.length > 3 ? `${order.length - 3} more, ` : ""}of ${num(all)} species`];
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
