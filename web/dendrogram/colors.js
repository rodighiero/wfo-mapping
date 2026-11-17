// The colors: by day and by night (THEMES, `theme`), the major groups',
// biomes', continents' and dates' (see dateScale), each drawn as the theme
// shows it (see shown), and OKLCH to sRGB.

import { below } from "./util.js";
import { DATES, settings } from "./settings.js";
import { data } from "../data.js";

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
export function dateScale(kind) {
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

// The colors a day (light) or night (dark) page needs of its own: the
// tree's, where it has no other (`ink`); the rings' (`ring`, as r, g, b);
// the lines' of none in particular (`other`, for OTHER_GREY), near the page,
// so the colored lines stand out; how the colors below are shown on it (see shown): their
// OKLCH lightness moved by `lift` and their chroma times `vivid`, darker by
// day and lighter at night, each further from the page; and how the colored
// lines are laid over each other (`blend`), so that where they gather they
// darken by day and brighten at night. The page's own, in index.html, which
// sets which is in use (see showTheme).
const THEMES = {
  light: { ink: "#000", ring: "0, 0, 0", other: "#a9a8a5", lift: -0.05, vivid: 1, blend: "multiply", shown: new Map() },
  dark: { ink: "#eee", ring: "238, 238, 238", other: "#5e5d5a", lift: 0.2, vivid: 1.15, blend: "screen", shown: new Map() },
};
export let theme = THEMES[document.documentElement.dataset.theme] ?? THEMES.light;
// The major groups' colors, when shown: nine hues 40° apart in OKLCH, all at
// lightness 0.55 and chroma 0.16 (or the most sRGB holds, 0.10 for the
// teal), so they stay vivid on a hairline; the cyan darker (0.45, 0.08), apart
// from the teal. They are handed out around the circle from the largest
// group, in this order, which keeps neighbouring sectors (12 o'clock included) apart
// for colour-blind readers (worst neighbouring ΔE 9.2) and everyone else
// (18.0), all at 3:1 or more against the page, by day as by night (see
// shown). Groups past the ninth by size fold into grey.
export const GROUP_PALETTE = ["#2171cc", "#ac5800", "#01856f", "#7a59c3", "#438502", "#a74696", "#867003", "#026071", "#bc3f53"];
export const OTHER_GREY = "#7b7a78";
// Each major group's color (see GROUP_PALETTE): the groups in the order they
// come round the dendrogram's circle (`order`, tree.js's ladderOrder, so that
// both pages give a group one color), starting from the largest; past
// the ninth largest (as many as GROUP_PALETTE has colors), grey. Indexed by
// group, as in the data.
export function assignGroupColors(data, order) {
  const { inf, group } = data;
  const size = new Array(inf.groups.length).fill(0), round = [];   // the groups as they come round
  for (const i of order) {
    const g = group[i];
    if (g === inf.no_group) continue;
    if (!size[g]) round.push(g);
    size[g]++;
  }
  const bySize = [...round].sort((a, b) => size[b] - size[a]);
  const colored = new Set(bySize.slice(0, GROUP_PALETTE.length));
  const start = round.indexOf(bySize[0]);
  const colors = new Array(inf.groups.length).fill(OTHER_GREY);
  let slot = 0;
  for (let k = 0; k < round.length; k++) {
    const g = round[(start + k) % round.length];
    if (colored.has(g)) colors[g] = GROUP_PALETTE[slot++];
  }
  return colors;
}
// The dates' colors, oldest to newest: blue to red, the newest red, through
// purple rather than a grey that would read as a date unknown, itself grey;
// both ends at 3:1 or more against the page, for a hairline (see shown). Blended in
// OKLCH ([lightness, chroma, hue]), so the purple keeps its chroma. In
// DATE_STEPS steps, so that the lines go in few strokes. The years published,
// over centuries rather than the dataset's few decades, have their own: green
// to amber, through olive, so the two scales are not read as one.
const DATE_RAMP = [[0.53, 0.15, 256], [0.57, 0.186, 385]];
const YEAR_RAMP = [[0.52, 0.12, 160], [0.62, 0.15, 60]];
const DATE_STEPS = 32;
const rampColors = (ramp) => Array.from({ length: DATE_STEPS }, (_, i) => {
  const e = i / (DATE_STEPS - 1), [L, C, H] = ramp[0].map((v, k) => v + (ramp[1][k] - v) * e);
  return hexOf(oklchRgb(L, C, H));
});
// A color as the page's theme shows it: one of those above (as "#rrggbb",
// with some chroma), its lightness and chroma as the theme says, the chroma
// lessened as far as sRGB needs, so the hue holds; anything else as it is.
export function shown(color) {
  let out = theme.shown.get(color);
  if (out) return out;
  const [L, C, H] = /^#[0-9a-f]{6}$/i.test(color) ? oklchOf(color) : [0, 0, 0];
  if (C < 0.03) out = color;
  else {
    const L1 = Math.min(1, Math.max(0, L + theme.lift));
    let lo = 0, hi = C * theme.vivid;
    if (!inGamut(oklchLinear(L1, hi, H))) {
      for (let k = 0; k < 20; k++) {
        const mid = (lo + hi) / 2;
        if (inGamut(oklchLinear(L1, mid, H))) lo = mid;
        else hi = mid;
      }
      hi = lo;
    }
    out = hexOf(oklchRgb(L1, hi, H));
  }
  theme.shown.set(color, out);
  return out;
}
// (whether a color stands for nothing in particular: the tree's ink, none
// known; see THEMES)
export const isNeutral = (color) => color === theme.ink || color === OTHER_GREY;
// An OKLCH color (H in degrees) in sRGB, [r, g, b] from 0 to 255, clipped to
// what sRGB holds.
function oklchRgb(L, C, H) {
  return oklchLinear(L, C, H).map(srgbByte);
}
// (in linear sRGB, unclipped; in sRGB when each channel is from 0 to 1)
function oklchLinear(L, C, H) {
  const a = C * Math.cos((H * Math.PI) / 180), b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
const inGamut = (rgb) => rgb.every((c) => c > -1e-4 && c < 1 + 1e-4);
const hexOf = (rgb) => `#${rgb.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
// (a linear sRGB channel, encoded, 0 to 255)
function srgbByte(c) {
  return Math.round(255 * Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)));
}
// A color as "#rrggbb" in OKLCH: [L, C, H], H in degrees.
function oklchOf(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b,
    0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(a, bb), (Math.atan2(bb, a) * 180) / Math.PI];
}
// The biomes' colors, from the same hues: the tropics green to cyan, the dry
// tropics ochre, the subtropics green, deserts brown, the temperate zone blue
// and the cold violet. A clade with no biome holding settings.majority of its
// species is grey, as is one with no species of known biome (mosses and
// liverworts, all of them).
const BIOME_COLORS = {
  "wet tropical": "#01856f", "montane tropical": "#026071", "seasonally dry tropical": "#867003",
  "subtropical": "#438502", "desert or dry shrubland": "#ac5800", "temperate": "#2171cc",
  "subalpine or subarctic": "#7a59c3",
};
// The continents' colors (TDWG's, as WCVP gives the native ranges), the nine
// hues again: Europe blue, Africa ochre, temperate Asia red, tropical Asia
// green-blue, Australasia brown, the Pacific cyan, North America violet,
// South America green and the Antarctic magenta. A clade with no continent
// holding settings.majority of its species, or two holding as many, is grey,
// as is one with no species of known range.
const CONTINENT_COLORS = {
  "Europe": "#2171cc", "Africa": "#867003", "Asia-Temperate": "#bc3f53", "Asia-Tropical": "#01856f",
  "Australasia": "#ac5800", "Pacific": "#026071", "Northern America": "#7a59c3", "Southern America": "#438502",
  "Antarctic": "#a74696",
};
export const TRAIT_COLORS = { biomes: BIOME_COLORS, continents: CONTINENT_COLORS };
// Day or night, as settings.night says (index.html starts as the system is,
// before the settings load).
export function showTheme() {
  const name = settings.night ? "dark" : "light";
  document.documentElement.dataset.theme = name;
  theme = THEMES[name];
}
