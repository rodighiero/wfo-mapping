// The inspector, the panels' account of what is selected, shared by the
// pages (the tree's and the globe's): its lines as cells of the
// inspector's grid (panels.css: #inspector).

import { data } from "./data.js";
import { field } from "./search.js";
import { num, setText } from "./util.js";
import { OTHER_GREY, TRAIT_COLORS, shown as shownColor } from "./colors.js";
import { TRAITS, speciesTallies } from "./taxa.js";

export const NONE = "–";   // the inspector's text where there is nothing to say
// Both views show the same citation and carry the WFO ID to the other view.
export function citationLines(x) {
  const ipni = field(x, 5);
  return [
    ["synonyms", data.n_synonyms[x] ? num(data.n_synonyms[x]) : "", ""],
    ["authorship", field(x, 2), ""],
    ["IPNI", ipni, "", `https://www.ipni.org/n/${ipni}`],
    ["published", field(x, 3), "published"],
  ];
}

export function taxonLinks(x, otherView, available = true) {
  const id = field(x, 1);
  return [
    ["WFO", id, "", `https://www.worldfloraonline.org/taxon/${id}`],
    ["open in", id && available ? otherView : "", "", `../${otherView}/?taxon=${encodeURIComponent(id)}`],
  ];
}

// The inspector's cells, from what it says (the tree's taxonLines and
// rankLines, the globe's selectedLines):
// a section's title, across the panel, over a hairline; and each line a
// row across it, on the inspector's grid's columns, its label, then its
// text. A label is its
// text, or [text, row] linked; a line's text is a string, or a list, one
// item per line, each its text or [text, page or row] linked; null, nothing
// (not even the placeholder); or { bar: [share, color] }, a bar that long
// in that color, the share after it. A line's fifth field, when there,
// tells its label is a rank, main or not, shown as in the ranks' panel,
// dots leading from it to the text.
export function inspectorCells(list) {
  const el = (tag, className, text) => {
    const e = document.createElement(tag);
    if (className) e.className = className;
    return text === undefined ? e : setText(e, text);
  };
  // (a link to a page, or to a taxon by its row: see pointable)
  const link = (text, href) => {
    // (another page of this site, as the other view of a taxon, in the same tab)
    if (typeof href === "string" && /^\.\.?\//.test(href)) return setText(Object.assign(document.createElement("a"), { href }), text);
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

// The values of TRAITS[kind] of the species of `rows` (see speciesTallies:
// a taxon's own row, or the tree's run's children's), most
// first, as the inspector's lines (see inspectorCells), each its name and a
// bar of its share of the species with any, in its color; the first
// TRAIT_TOP, the others only counted, in a note: "wet tropical" 72%,
// "temperate" 20%, "dry tropical" 5%, "2 more biomes" (with a mask, a
// species counted in each of its own, the shares may add up to more than
// 100%). A single species, its own, each only its name; a taxon below one,
// its species' (the rows below one species are siblings under it); none,
// the placeholder.
const TRAIT_TOP = 3;
export function traitLines(kind, rows) {
  const { inf } = data, K = inf[kind].length, { mask, column } = TRAITS[kind];
  const { counts, total } = speciesTallies(data, kind), tally = new Uint32Array(K);
  let all = 0;
  const add = (x) => {
    for (let k = 0; k < K; k++) tally[k] += counts[x * K + k];
    all += total[x];
  };
  for (const x of rows) add(x);
  if (all === 0) {
    const own = data[column][rows[0]];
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
