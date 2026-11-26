// The pages' defaults, shared by the pages (the tree's and the
// globe's): each page's settings.json, read at startup, and saved back
// through the dev server (see vite.config.js) as the settings change.

// The defaults at `url` (a page's settings.json), as an object; null if
// there are none, or they are not an object.
export async function readDefaults(url) {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const saved = await response.json();
    return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : null;
  } catch {
    return null;
  }
}

// A function that saves the settings it is given as the defaults, POSTed to
// `path` (/settings, or /settings/PAGE), once they have stopped changing
// for a moment (a slider changes them as it is dragged); Sets as arrays.
// Without the dev server (a built page, on a static host), they are not
// saved.
export function defaultsSaver(path) {
  let saving, pending;
  function flush(leaving = false) {
    clearTimeout(saving);
    if (!pending) return;
    const body = pending;
    pending = undefined;
    if (leaving && navigator.sendBeacon(path, new Blob([body], { type: "application/json" }))) return;
    fetch(path, { method: "POST", body, keepalive: true, headers: { "Content-Type": "application/json" } }).catch(() => {});
  }
  addEventListener("pagehide", () => flush(true));
  return (settings) => {
    pending = JSON.stringify(settings, (key, value) => (value instanceof Set ? [...value] : value), 2);
    clearTimeout(saving);
    saving = setTimeout(flush, 500);
  };
}
