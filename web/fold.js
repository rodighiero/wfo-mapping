// The settings' panels' folding, shared by the pages (see panels.css): each
// panel's title folds it to the title, or unfolds it, as the sign after it
// does; one open at a time in a column.

// The panels' folds, kept in this browser under `key` (none kept: each as it
// is at first). Returns foldable(panel, title, folded), which gives `panel`
// its title, which folds the panel to it, or unfolds it, when clicked, as the
// sign after it does; folded at first with `folded`, unless the viewer last
// left it otherwise. Unfolding it folds the others in its column, so that one
// is open at a time: they at once, so that its title does not slide along as
// they fold, only what it holds.
export function folding(key) {
  let folds = {};
  try {
    const kept = JSON.parse(localStorage.getItem(key));
    if (kept && typeof kept === "object") folds = kept;
  } catch {}
  // Fold foldable `panel` to its title, or unfold it, its sign saying so;
  // with `snap`, at once rather than sliding (see panels.css).
  function fold(panel, folded, snap = false) {
    const title = panel.dataset.title, sign = panel.querySelector("header .fold");
    panel.classList.toggle("snap", snap);
    panel.classList.toggle("folded", folded);
    sign.textContent = folded ? "+" : "−";
    sign.setAttribute("aria-expanded", String(!folded));
    sign.title = `${folded ? "show" : "hide"} ${title.toLowerCase()}`;
    folds[title] = folded;
  }
  return function foldable(panel, title, folded = false) {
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
      try { localStorage.setItem(key, JSON.stringify(folds)); } catch {}
    });
  };
}
