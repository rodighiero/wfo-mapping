// The search's matching, shared by the pages (the dendrogram's and the
// landscape's): each taxon's fields from the names (data.js), and the taxa
// whose names match what is typed.

import { data, names } from "./data.js";

// Field i of row x's line in web_txt.txt.gz (see web_export.py): 0 its
// name, 1 its WFO ID, 2 its authorship, 3 where it was published, 4 its
// basionym, 5 its IPNI ID (less its prefix), 6 a page about it elsewhere
// (* for POWO's for its IPNI ID); "" until the names have loaded, or if
// none. The last line asked for is kept split.
let fieldsOf = { x: -1, fields: [] };
export function field(x, i) {
  if (!names) return "";
  if (fieldsOf.x !== x) fieldsOf = { x, fields: names[x]?.split("\t") ?? [] };
  return fieldsOf.fields[i] ?? "";
}

// The rows matching `query`, best first, at most SEARCH_LIMIT: the taxa
// whose names start with it, then those with a word that does, then those
// that hold it anywhere; within each, those `out` says are left out of the
// page last (1; else 0), then coarser ranks, then larger clades; or, for a
// whole WFO ID, its taxon. None for less than two letters, or before the
// names have loaded.
export const SEARCH_LIMIT = 12;
let lowerNames = null;   // every row's name in lower case, for matching (made at the first search)
export function findTaxa(query, out = () => 0) {
  const q = query.trim().toLowerCase();
  if (!names || q.length < 2) return [];
  if (/^wfo-\d{10}$/.test(q)) {
    const x = names.findIndex((line) => line.split("\t", 2)[1] === q);
    return x >= 0 ? [x] : [];
  }
  lowerNames ??= names.map((line) => line.split("\t", 1)[0].toLowerCase());
  const { level, n_species } = data;
  // how well a name matches (lower is better; -1: not at all)
  const score = (name) => (name === q ? 0 : name.startsWith(q) ? 1 : name.includes(" " + q) ? 2 : name.includes(q) ? 3 : -1);
  // a before b: the better match, not left out, coarser, more species
  const before = (a, b) => a.score - b.score || a.out - b.out || level[a.x] - level[b.x]
    || n_species[b.x] - n_species[a.x] || a.x - b.x;
  // the best so far, in order
  const best = [];
  for (let x = 0; x < lowerNames.length; x++) {
    const s = score(lowerNames[x]);
    if (s < 0) continue;
    const m = { x, score: s, out: out(x) };
    if (best.length === SEARCH_LIMIT && before(m, best[best.length - 1]) >= 0) continue;
    let i = best.length;
    while (i > 0 && before(m, best[i - 1]) < 0) i--;
    best.splice(i, 0, m);
    if (best.length > SEARCH_LIMIT) best.pop();
  }
  return best.map((m) => m.x);
}

// The taxon selected, kept in the page's URL as its WFO ID (?taxon=), so
// that a link opens on it, and carried by the menu's links to the other
// pages (nav.views), so that going to one shows it there too.
export const taxonInUrl = () => new URLSearchParams(location.search).get("taxon");
// (the row of a WFO ID; -1: none, or before the names have loaded)
export const rowOfId = (id) => (names && id ? names.findIndex((line) => line.split("\t", 2)[1] === id) : -1);
export function keepTaxon(id) {
  const url = new URL(location.href);
  if (id) url.searchParams.set("taxon", id);
  else url.searchParams.delete("taxon");
  if (url.href !== location.href) history.replaceState(null, "", url);
  for (const a of document.querySelectorAll("nav.views a:not([aria-current]):not(.home)")) {
    a.dataset.href ??= a.getAttribute("href");
    a.setAttribute("href", id ? `${a.dataset.href}?taxon=${encodeURIComponent(id)}` : a.dataset.href);
  }
}
