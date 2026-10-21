// The settings: what can be changed, their defaults (web/settings.json
// overriding them, see loadSettings), the panels' controls for them (see
// CONTROLS and panels.js), and their saving as they change.

const SETTINGS = new URL("settings.json", import.meta.url);

export const settings = {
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
export const TRAITS = {
  biomes: { column: "biome" },
  continents: { column: "continent", mask: true },
};
// (whether the lines show one of TRAITS)
export const traitShown = () => settings.colors in TRAITS;
// What the lines' colors can show in time, by COLORINGS value: the column
// with each taxon's date (see treeStructure for a run's), in days, WFO's
// record's, or with `years`, in years, its name's publication, the scale
// starting no earlier than `from`. Those with the same `scale` share their
// colors, so that a record changed reads no older than when it was added.
export const DATES = {
  added: { column: "created", scale: "record" },
  changed: { column: "modified", scale: "record" },
  // (botanical nomenclature starts in 1753, with Linnaeus' Species Plantarum)
  published: { column: "year", scale: "years", years: true, from: 1753 },
};
export const dateShown = () => settings.colors in DATES;
// (whether the glow is shown: the lines have colors to glow with)
export const glowShown = () => settings.showGlow && settings.colors !== "none";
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
export const CONTROLS = [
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
export const LOG_STEPS = 1000;     // slider positions of a log control

// Defaults saved from the panel, if any: web/settings.json overrides the
// values in `settings`; keys it lacks keep theirs, keys `settings` lacks are
// ignored, and so is a value of the wrong kind (a slider's is kept in its
// range, a choice's must be one of its options).
export async function loadSettings() {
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
export function saveSettings() {
  clearTimeout(saving);
  saving = setTimeout(() => {
    // the Sets as arrays
    const json = JSON.stringify(settings, (key, value) => (value instanceof Set ? [...value] : value), 2);
    fetch("/settings", { method: "POST", body: json, headers: { "Content-Type": "application/json" } }).catch(() => {});
  }, 500);
}
