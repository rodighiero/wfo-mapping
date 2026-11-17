// The inspector, the panels' account of what is selected, shared by the
// pages (the dendrogram's and the landscape's): its lines as cells of the
// inspector's grid (panels.css: #inspector).

import { setText } from "./dendrogram/util.js";
import { shown as shownColor } from "./dendrogram/colors.js";

export const NONE = "–";   // the inspector's text where there is nothing to say
// The inspector's cells, from what it says (the dendrogram's taxonLines and
// rankLines, the landscape's selectedLines):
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
