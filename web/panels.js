// The settings' panels: each folding to its title (see foldable), and their
// controls, built from CONTROLS (see buildControls).

import { setText } from "./util.js";
import { DATES, LOG_STEPS, saveSettings, settings } from "./settings.js";
import { OTHER_GREY, shown } from "./colors.js";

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
export function buildControls(column, controls, onChange, lists) {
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
        bar.style.background = `linear-gradient(to right, ${dates.colors.map(shown).join(", ")})`;
        ends.replaceChildren(...dates.labels.map((y) => setText(document.createElement("span"), String(y))));
      });
    } else if (c.legend) {
      // each name in its color, a line to it, as the theme shows it (see
      // shown); in its own text color, if it has one
      for (const [name, color, text = color] of lists[c.legend]) {
        const span = Object.assign(document.createElement("span"), { textContent: name });
        input.append(span);
        syncs.push(() => (span.style.color = shown(text)));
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
          syncs.push(() => (label.style.color = settings.colors === "groups" && box.checked ? shown(color) : ""));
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
