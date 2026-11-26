// The search, shared by the pages (the tree's and the globe's):
// each taxon's fields from the names (data.js), the taxa whose names match
// what is typed, the taxon selected kept in the URL, and the field itself
// (searchField).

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
// Every row's name in lower case, for matching: made in the background once
// the names have loaded (see prepareSearch), a slice at a time while the
// browser is idle, so that the first search does not wait for it; finished
// at once if a search comes first.
let lowerNames = null, lowered = 0;
const lowerUpTo = (end) => {
  lowerNames ??= new Array(names.length);
  for (; lowered < end; lowered++) lowerNames[lowered] = names[lowered].split("\t", 1)[0].toLowerCase();
};
// (where the browser has no idle callbacks, slices of 8 ms between tasks)
const idle = globalThis.requestIdleCallback ?? ((f) => setTimeout(() => {
  const end = performance.now() + 8;
  f({ timeRemaining: () => Math.max(0, end - performance.now()) });
}, 0));
export function prepareSearch() {
  if (!names) return;
  idle(function slice(deadline) {
    while (lowered < names.length && deadline.timeRemaining() > 1) lowerUpTo(Math.min(names.length, lowered + 5000));
    if (lowered < names.length) idle(slice);
  });
}
export function findTaxa(query, out = () => 0) {
  const q = query.trim().toLowerCase();
  if (!names || q.length < 2) return [];
  if (/^wfo-\d{10}$/.test(q)) {
    const x = rowOfId(q);
    return x >= 0 ? [x] : [];
  }
  lowerUpTo(names.length);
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
export function rowOfId(id) {
  const key = id?.trim().toLowerCase();
  if (!names || !key) return -1;
  return names.findIndex((line) => {
    const start = line.indexOf("\t") + 1, end = start + key.length;
    return start > 0 && line.startsWith(key, start) && (end === line.length || line[end] === "\t");
  });
}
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

// The search's field, shared by the pages: #search-input, its results under
// it (#search-results) and the cross beside it (#clear). Typing lists the
// taxa found (see findTaxa), each with its rank, the one Enter picks
// underlined (↑ and ↓ move it); those `outOf(x)` leaves out of the page
// (1; else 0) greyed, with `outWhy(x)` as their tooltip, and passed over.
// Not typing, the field holds `held()`, the name of what is selected;
// empty, it names `hint()`, what is pointed at, greyed, else what to type.
// Entered by a click, it is marked whole (unless the press dragged over some
// of it), so that typing replaces it. "/" goes to the field; Escape undoes
// what is typed, else unselects (`unselect`), else leaves the field; the
// cross unselects and empties it. Picking a result (Enter, or the page
// calling `pick`, as its list's clicks do) leaves the field and hands the
// row to `onPick`. `listed`, when given, is called once the list has
// changed or gone. Returns { show, pick, endTyping, list }: `show` shows
// the field again (held, hint or selection changed); `endTyping` gives up
// what is typed for the name held (as selecting does).
export function searchField({ outOf, outWhy, held, hint, hasSelected, onPick, unselect, listed = () => {} }) {
  const input = document.getElementById("search-input"), list = document.getElementById("search-results");
  const clear = document.getElementById("clear");
  let results = [], active = -1;   // the rows listed, and the one Enter picks (-1: none)
  let typing = false;              // the field holds what is typed in it, not the name held
  let namesFailed = false;
  function show() {
    const name = held(), pointed = hint();
    if (!typing && input.value !== name) input.value = name;
    input.classList.toggle("held", !typing && name !== "");
    input.classList.toggle("pointing", pointed !== "");
    const placeholder = namesFailed ? "Names unavailable" : pointed || (names ? "Search a name or WFO ID" : "loading names…");
    if (input.placeholder !== placeholder) input.placeholder = placeholder;
    clear.disabled = !input.value && !hasSelected();
  }
  // "no taxa found" when what is typed finds none; nothing while it is too
  // short, or the field holds a name
  function showResults() {
    const items = results.map((x, i) => {
      const out = outOf(x), li = document.createElement("li");
      li.className = out ? "out" : i === active ? "active" : "";
      li.title = out ? outWhy(x) : [field(x, 0), field(x, 2)].filter(Boolean).join(" ");
      li.append(Object.assign(document.createElement("span"), { className: "name", textContent: field(x, 0) }),
        Object.assign(document.createElement("span"), { className: "rank", textContent: data.inf.ranks[data.level[x]] }));
      if (!out) li.dataset.x = x;
      return li;
    });
    if (!items.length && names && typing && input.value.trim().length >= 2) {
      items.push(Object.assign(document.createElement("li"), { className: "empty", textContent: "no taxa found" }));
    }
    list.replaceChildren(...items);
    list.hidden = !items.length || document.activeElement !== input;
    listed();
  }
  // (the first of `results` to pick, from `from` on in `step`s, round; -1: none)
  function nextResult(from, step) {
    for (let k = 0; k < results.length; k++) {
      const i = (((from + step * k) % results.length) + results.length) % results.length;
      if (!outOf(results[i])) return i;
    }
    return -1;
  }
  function searchAgain() {
    results = typing ? findTaxa(input.value, outOf) : [];
    active = nextResult(0, 1);
    showResults();
  }
  function pick(x) {
    if (!typing || list.hidden || !results.includes(x) || outOf(x)) return;
    list.hidden = true;
    input.blur();
    onPick(x);
  }
  input.addEventListener("input", () => {
    typing = true;
    show();
    searchAgain();
  });
  // (entered by a press, the field is marked once it is let go: the press
  // places the caret, unless it dragged over some of the name)
  let entering = false;
  input.addEventListener("mousedown", () => (entering = document.activeElement !== input));
  input.addEventListener("click", () => {
    if (entering && !typing && input.selectionStart === input.selectionEnd) input.select();
    entering = false;
  });
  input.addEventListener("focus", () => {
    if (!typing) input.select();
    searchAgain();
  });
  input.addEventListener("blur", () => {
    list.hidden = true;
    listed();
    if (typing && hasSelected()) {
      typing = false;
      show();
    }
  });
  input.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!typing || !results.length) return;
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
      if (input.value !== held()) {
        typing = false;
        show();
        searchAgain();
      } else if (hasSelected()) unselect();
      else input.blur();
    }
  });
  // (a press on the list keeps the field's focus, and so the list)
  list.addEventListener("mousedown", (e) => e.preventDefault());
  clear.addEventListener("click", () => {
    unselect();
    input.focus();
  });
  addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement !== input && !input.disabled) {
      e.preventDefault();
      input.focus();
    }
  });
  function endTyping() {
    typing = false;
    results = [];
    active = -1;
    list.hidden = true;
  }
  function namesUnavailable() {
    namesFailed = true;
    input.disabled = true;
    show();
  }
  return { show, pick, list, endTyping, namesUnavailable };
}
