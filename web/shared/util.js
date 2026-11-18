// Small helpers the modules share: angles round the circle, a binary
// search, the easing of what moves, and numbers and text as the page writes
// them.

export const TURN = 2 * Math.PI;   // a full turn, in radians
// How far round from angle `from` the angle a is, clockwise: 0 to a turn.
export const turnFrom = (a, from) => (((a - from) % TURN) + TURN) % TURN;
// Numbers as the page writes them, 382,386.
export const num = new Intl.NumberFormat("en").format;
// Day d, in days from 1970-01-01, as the page writes it, 2022-04-16.
export const dayText = (d) => new Date(d * 86400000).toISOString().slice(0, 10);

// Set `el`'s text, every word with a figure in it (a count, a date, an ID)
// in mono, as the ranks' counts (see .num in index.html).
const FIGURES = /([^\s·—()›,;:]*\d(?:[^\s·—()›]*[^\s·—()›,;:.])?)/;
export function setText(el, text) {
  el.replaceChildren(...text.split(FIGURES).map((part, i) =>
    i % 2 ? Object.assign(document.createElement("span"), { className: "num", textContent: part }) : part));
  return el;
}

// How many of the sorted `list` are below v; with lo and hi, the index of
// the first of list[lo] … list[hi - 1] not below v (hi if none).
export function below(list, v, lo = 0, hi = list.length) {
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] < v) lo = mid + 1; else hi = mid;
  }
  return lo;
}

// (slow at both ends)
export const ease = (e) => (e < 0.5 ? 4 * e * e * e : 1 - (2 - 2 * e) ** 3 / 2);
// (slow at the end only)
export const easeOut = (e) => 1 - (1 - e) ** 3;
