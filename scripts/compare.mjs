// Compare the page as drawn by a commit (HEAD unless another is given) and by
// the working copy, step by step: the same scenario played on both in a
// headless Chrome or Brave, a screenshot and the text it shows at each step,
// compared pixel for pixel. For checking that a change draws what it did.
//
//   npm run compare                      # HEAD against the working copy
//   npm run compare -- HEAD~3            # another commit
//   npm run compare -- --variants none   # only some settings (see VARIANTS)
//   npm run compare -- --keep            # keep every screenshot, not only those that differ
//
// The commit is checked out in a temporary git worktree; each side is served
// by its own Vite dev server, on ports of its own, so a server already
// running is left alone. The page's settings come from web/tree/settings.json with
// the variant's colors and theme, served by the harness, and its saves are
// swallowed: no settings file is written. The scenario zooms where lines are
// drawn, freezes the tree part-way through its moves (a clock of the
// harness's), points at lines and clicks them, pans, zooms out, flies to a
// taxon and to a rank, then points at and clicks a line of the inspector's
// branch and the ranks in their panel, and points at a search's result and
// picks it. Screenshots that differ go to the
// output folder with a third image marking the pixels that do. Exits 1 if
// any step differs. The browser: $CHROME, else the first of BROWSERS found.

import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BROWSERS = [
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/brave-browser",
];
// the settings each run is drawn with, over web/tree/settings.json's
const VARIANTS = {
  none: { colors: "none" },
  ranks: { colors: "none", layout: "ranks" },
  groups: { colors: "groups", night: false },
  published: { colors: "published", night: true },
};
const PORTS = { base: 8101, work: 8102, devtools: 9339 };
// where each side serves the tree: at the root before the visualizations
// had folders of their own (web/), at /dendrogram/ once the landscape came
// (web/dendrogram/), at /tree/ since the pages were renamed (web/tree/)
const pageOf = (cwd) => (existsSync(join(cwd, "web/tree")) ? "/tree/"
  : existsSync(join(cwd, "dendrogram")) || existsSync(join(cwd, "web/dendrogram")) ? "/dendrogram/" : "/");
const SIZE = { width: 1400, height: 900 };

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const ref = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--variants") ?? "HEAD";
const variants = (option("variants") ?? Object.keys(VARIANTS).join(",")).split(",");
for (const v of variants) if (!VARIANTS[v]) throw new Error(`no variant "${v}" (${Object.keys(VARIANTS).join(", ")})`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The two sides: the commit in a worktree, the working copy where it is.
const tmp = mkdtempSync(join(tmpdir(), "wfo-compare-"));
const out = join(tmp, "out");
mkdirSync(out);
const worktree = join(tmp, "base");
execFileSync("git", ["worktree", "add", "--quiet", "--detach", worktree, ref], { cwd: ROOT });
symlinkSync(join(ROOT, "node_modules"), join(worktree, "node_modules"));
const PAGE = { [PORTS.base]: pageOf(worktree), [PORTS.work]: pageOf(ROOT) };
const children = [];
// (the servers and the browser stopped, the worktree removed; the output
// kept when it holds something)
const finish = (keepOutput) => {
  for (const child of children) child.kill();
  try { execFileSync("git", ["worktree", "remove", "--force", worktree], { cwd: ROOT, stdio: "ignore" }); } catch {}
  execFileSync("git", ["worktree", "prune"], { cwd: ROOT });
  if (!keepOutput) rmSync(tmp, { recursive: true, force: true });
};
process.on("SIGINT", () => { finish(false); process.exit(130); });

// Start a process and wait for a line of its output to match `ready`.
function start(command, argv, cwd, ready) {
  return new Promise((ok, fail) => {
    const child = spawn(command, argv, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    children.push(child);
    let seen = "";
    const look = (data) => { seen += data; if (ready.test(seen)) ok(child); };
    child.stdout.on("data", look);
    child.stderr.on("data", look);
    child.on("exit", (code) => fail(new Error(`${command} exited (${code}):\n${seen}`)));
  });
}

// A tab of the browser, driven by the DevTools protocol.
async function openTab() {
  const tab = await (await fetch(`http://localhost:${PORTS.devtools}/json/new?about:blank`, { method: "PUT" })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  const waiting = new Map(), errors = [];
  let id = 0;
  const send = (method, params = {}) => new Promise((ok) => {
    waiting.set(++id, ok);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const listeners = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d.result ?? d); waiting.delete(d.id); }
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
    for (const listen of listeners) listen(d);
  };
  await new Promise((ok) => (ws.onopen = ok));
  const ev = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.value;
  return { send, ev, errors, listen: (f) => listeners.push(f), close: () => ws.close() };
}

// The scenario, on the side served at `port`, drawn with `settings`: each
// step's screenshot (base64 PNG) and text.
async function play(port, settings) {
  const { send, ev, errors, listen, close } = await openTab();
  await send("Runtime.enable");
  await send("Page.enable");
  // the settings served, the saves swallowed
  await send("Fetch.enable", { patterns: [{ urlPattern: "*settings.json*" }, { urlPattern: "*/settings" }, { urlPattern: "*/settings/*" }] });
  listen((d) => {
    if (d.method !== "Fetch.requestPaused") return;
    const post = d.params.request.method === "POST";
    send("Fetch.fulfillRequest", { requestId: d.params.requestId, responseCode: post ? 204 : 200,
      responseHeaders: [{ name: "Content-Type", value: "application/json" }],
      body: post ? "" : Buffer.from(JSON.stringify(settings)).toString("base64") });
  });
  // the page's clock, which the harness can stop (`__freeze`: the time it shows; null: the real one)
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: "{ const real = performance.now.bind(performance); window.__freeze = null; performance.now = () => window.__freeze ?? real(); }",
  });
  await send("Emulation.setDeviceMetricsOverride", { ...SIZE, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: `http://localhost:${port}${PAGE[port]}` });
  await sleep(1500);
  const loaded = `location.port === "${port}" && document.getElementById("search-input") && !document.getElementById("search-input").disabled`;
  for (let t = 0; !(await ev(loaded)); t++) {
    if (t > 300) throw new Error(`the page on ${port} did not load`);
    await sleep(200);
  }
  await sleep(1000);

  const steps = [];
  const snap = async (name) => {
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    const text = await ev(`[document.getElementById("view-info").textContent, document.getElementById("search-input").value,
      document.getElementById("search-input").placeholder, document.getElementById("inspector-lines").innerText.replace(/\\n/g, " / ")].join(" | ")`);
    steps.push({ name: `${String(steps.length).padStart(2, "0")}-${name}`, png: data, text });
  };
  const wheel = (x, y, dy) => send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: dy });
  const mouse = (type, x, y, buttons = 0) => send("Input.dispatchMouseEvent",
    { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons, clickCount: type === "mouseMoved" ? 0 : 1 });
  const click = async (x, y) => { await mouse("mousePressed", x, y); await mouse("mouseReleased", x, y); };
  const key = async (k) => {
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: k, windowsVirtualKeyCode: k === "Enter" ? 13 : k === "Escape" ? 27 : 0 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k });
  };
  // the drawn pixel of the canvas nearest (x, y), between the panels
  const drawnNear = (x, y) => ev(`(() => {
    const c = document.getElementById("tree"), d = devicePixelRatio, R = 160, W = 2 * R * d;
    const img = c.getContext("2d").getImageData((${x} - R) * d, (${y} - R) * d, W, W);
    let best = [${x}, ${y}], far = Infinity;
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
      if (img.data[4 * (j * W + i) + 3] < 200) continue;
      const px = ${x} - R + i / d, py = ${y} - R + j / d;
      if (px < 190 || px > 1080) continue;
      const dd = (px - ${x}) ** 2 + (py - ${y}) ** 2;
      if (dd < far) [far, best] = [dd, [px, py]];
    }
    return best;
  })()`);
  // zoom in at what is drawn nearest (x, y); the move that follows frozen at a third and two thirds, then ended
  const zoom = async (x, y, steps, name) => {
    const [px, py] = await drawnNear(x, y);
    for (let k = 0; k < steps; k++) { await wheel(px, py, -150); await sleep(25); }
    const T = await ev("window.__freeze = performance.now()");
    await sleep(700);
    await ev(`window.__freeze = ${T} + 350 / 3`); await sleep(150); await snap(`${name}-moving`);
    await ev(`window.__freeze = ${T} + 700 / 3`); await sleep(150); await snap(`${name}-moving-more`);
    await ev("window.__freeze = null"); await sleep(800); await snap(name);
  };
  // the pointer moved to (x, y), or pressed and let go there, and what that shows
  const hover = async (x, y, name) => { await mouse("mouseMoved", x, y); await sleep(250); await snap(name); };
  const press = async (x, y, name) => { await click(x, y); await sleep(400); await snap(name); };
  const point = async (x, y, name) => {
    const [px, py] = await drawnNear(x, y);
    await hover(px, py, name);
    return [px, py];
  };
  // where to point at what `find` (an expression) finds on the page; none, an error
  const centre = async (find) => {
    const box = await ev(`(() => { const e = ${find}; if (!e) return null; const b = e.getBoundingClientRect(); return [b.left + Math.min(20, b.width / 2), b.top + b.height / 2]; })()`);
    if (!box) throw new Error(`nothing to point at: ${find}`);
    return box;
  };
  const rankRow = (rank) => `document.querySelector('#ranks li[data-rank="${rank}"] .name')`;
  // text typed into the search's field
  const search = async (text) => {
    await ev(`document.getElementById("search-input").focus(), 1`);
    await send("Input.insertText", { text }); await sleep(500);
  };

  await snap("start");
  for (const [x, y] of [[700, 200], [940, 330], [960, 560], [450, 560]]) await point(x, y, `point-${x}-${y}`);
  await zoom(700, 160, 10, "zoom");
  const [sx, sy] = await point(640, 420, "point");
  await press(sx, sy, "select");
  await zoom(760, 380, 8, "zoom-deeper");
  await zoom(620, 460, 8, "zoom-deepest");
  await mouse("mouseMoved", 600, 450); await mouse("mousePressed", 600, 450, 1);
  for (let k = 1; k <= 20; k++) { await mouse("mouseMoved", 600 + k * 10, 450 - k * 5, 1); await sleep(16); }
  await mouse("mouseReleased", 800, 350); await sleep(800); await snap("pan");
  await key("Escape"); await sleep(200);
  for (let k = 0; k < 40; k++) { await wheel(700, 450, 150); await sleep(25); }
  await sleep(2000); await snap("zoom-out");
  await search("Rosa canina"); await key("Enter"); await sleep(400);
  await ev(`document.getElementById("locate").click(), 1`); await sleep(2600); await snap("fly-to-taxon");
  await key("Escape"); await sleep(200);
  await ev(`${rankRow("genus")}.click(), 1`); await sleep(300);
  await ev(`document.getElementById("locate").click(), 1`); await sleep(2600); await snap("fly-to-rank");
  // from 1× (a double-click), to a moss: a branch from the root not by a subkingdom's ring
  await key("Escape"); await sleep(200);
  await mouse("mousePressed", 700, 450); await mouse("mouseReleased", 700, 450);
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: 700, y: 450, button: "left", clickCount: 2 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 700, y: 450, button: "left", clickCount: 2 });
  await sleep(1500);
  await search("Sphagnum palustre"); await key("Enter"); await sleep(400);
  await ev(`document.getElementById("locate").click(), 1`); await sleep(2600); await snap("fly-to-moss");
  // the panels, pointed at and clicked as the tree is: the moss's branch, a
  // line of it pointed at and picked; then the ranks', a rank pointed at,
  // selected, its smallest largest pointed at by its species, another rank
  // pointed at, the first clicked again, unselecting, and the pointer moved
  // along its row, which stays quiet
  const branchLine = (rank) => `[...document.querySelectorAll("#inspector .line[data-x]")].find((l) => l.querySelector(".label").textContent === "${rank}")?.querySelector(".label")`;
  const [bx, by] = await centre(branchLine("genus"));
  await hover(bx, by, "point-branch");
  await press(bx, by, "pick-from-branch");
  await key("Escape"); await sleep(200);
  await ev(`(() => { const panel = document.getElementById("ranks").closest(".panel"); if (panel.classList.contains("folded")) panel.querySelector("header").click(); return 1; })()`);
  await sleep(600);
  const [fx, fy] = await centre(rankRow("family")), [gx, gy] = await centre(rankRow("genus"));
  await hover(fx, fy, "point-rank");
  await press(fx, fy, "select-rank");
  const [lx, ly] = await centre(`[...document.querySelectorAll("#inspector .line")].at(-1)?.lastElementChild`);
  await hover(lx, ly, "point-largest");
  await hover(gx, gy, "point-other-rank");
  await mouse("mouseMoved", fx, fy); await press(fx, fy, "unselect-rank");
  await hover(fx + 3, fy, "quiet-rank");
  // a search's result pointed at, standing out in the tree, then picked
  await search("Rosa");
  const [rx, ry] = await centre(`[...document.querySelectorAll("#search-results li")].find((l) => !l.classList.contains("out") && !l.classList.contains("empty"))`);
  await hover(rx, ry, "point-result");
  await press(rx, ry, "pick-result");
  // a taxon picked in the search, drawn in a bundle: a click on the bundle
  // unselects it. Where the bundle is: among the pixels the taxon, selected,
  // makes stand out (turning opaque), the one where pointing names the
  // deepest of its branch.
  await key("Escape"); await mouse("mouseMoved", 60, 40); await sleep(300);
  await ev(`(() => { const c = document.getElementById("tree"); window.__before = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; return 1; })()`);
  await search("Sphagnum palustre"); await key("Enter"); await sleep(600);
  const branch = await ev(`[...document.querySelectorAll("#inspector .line")].map((l) => l.lastElementChild.textContent)`);
  const marked = await ev(`(() => {
    const c = document.getElementById("tree"), d = devicePixelRatio, now = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, all = [];
    for (let i = 0; i < now.length; i += 4) {
      // (the lines standing out drawn opaque, the rings marked faint)
      if (now[i + 3] < 200 || __before[i + 3] >= 200) continue;
      const x = (i / 4) % c.width / d, y = Math.floor(i / 4 / c.width) / d;
      if (x > 190 && x < 1080) all.push([x, y]);
    }
    return all.filter((_, k) => k % Math.max(1, Math.floor(all.length / 60)) === 0);
  })()`);
  await key("Escape"); await sleep(300);
  let line = null, deepest = -1;
  for (const [x, y] of marked) {
    await mouse("mouseMoved", x, y); await sleep(30);
    const at = branch.indexOf(await ev(`document.getElementById("search-input").placeholder`));
    if (at > deepest) [line, deepest] = [[x, y], at];
  }
  if (!line) throw new Error(`no line of Sphagnum palustre's branch among ${marked.length} points`);
  await mouse("mouseMoved", 60, 40);
  await search("Sphagnum palustre"); await key("Enter"); await sleep(600);
  await mouse("mouseMoved", ...line); await press(...line, "unselect-in-tree");
  close();
  return { steps, errors };
}

// How two screenshots differ, worked out in a tab: how many pixels, the box
// round them, and an image of the second marking them in red (none: null).
async function differ(tab, a, b) {
  if (a === b) return null;
  return tab.ev(`(async () => {
    const load = async (png) => createImageBitmap(await (await fetch("data:image/png;base64," + png)).blob());
    const [A, B] = await Promise.all([load("${a}"), load("${b}")]);
    const w = Math.max(A.width, B.width), h = Math.max(A.height, B.height);
    const canvas = (img) => { const c = new OffscreenCanvas(w, h), g = c.getContext("2d"); g.drawImage(img, 0, 0); return g.getImageData(0, 0, w, h); };
    const pa = canvas(A).data, pb = canvas(B), d = pb.data;
    let count = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let i = 0; i < w * h; i++) {
      const same = pa[4 * i] === d[4 * i] && pa[4 * i + 1] === d[4 * i + 1] && pa[4 * i + 2] === d[4 * i + 2] && pa[4 * i + 3] === d[4 * i + 3];
      if (same) { d[4 * i + 3] = 60; continue; }
      count++;
      const x = i % w, y = (i - x) / w;
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
      [d[4 * i], d[4 * i + 1], d[4 * i + 2], d[4 * i + 3]] = [255, 0, 0, 255];
    }
    if (!count) return null;
    const c = new OffscreenCanvas(w, h);
    c.getContext("2d").putImageData(pb, 0, 0);
    const blob = await c.convertToBlob({ type: "image/png" }), bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { count, box: [x0, y0, x1, y1], marked: btoa(bin) };
  })()`);
}

let failed = false;
try {
  const browser = process.env.CHROME ?? BROWSERS.find((path) => existsSync(path));
  if (!browser) throw new Error("no Chrome or Brave found: set CHROME to one");
  const vite = (cwd, port) => start(join(cwd, "node_modules/.bin/vite"), ["--port", String(port), "--strictPort"], cwd, /Local:/);
  await Promise.all([vite(worktree, PORTS.base), vite(ROOT, PORTS.work),
    start(browser, ["--headless=new", `--user-data-dir=${join(tmp, "browser")}`, `--remote-debugging-port=${PORTS.devtools}`, "about:blank"], tmp, /DevTools listening/)]);
  const own = JSON.parse(readFileSync(join(ROOT, "web/tree/settings.json"), "utf8"));
  console.log(`comparing ${ref} with the working copy: ${variants.join(", ")}`);
  const tab = await openTab();
  for (const variant of variants) {
    const settings = { ...own, ...VARIANTS[variant] };
    const base = await play(PORTS.base, settings), work = await play(PORTS.work, settings);
    for (const [side, run] of [[ref, base], ["working copy", work]]) for (const error of run.errors) console.log(`  ${variant}: error in ${side}: ${error}`);
    if (work.errors.length) failed = true;
    for (let i = 0; i < Math.max(base.steps.length, work.steps.length); i++) {
      const a = base.steps[i], b = work.steps[i], name = `${variant}-${(a ?? b).name}`;
      const d = a && b ? await differ(tab, a.png, b.png) : { count: "all" };
      const textSame = a?.text === b?.text;
      if (flag("keep") || d || !textSame) {
        if (a) writeFileSync(join(out, `${name}-base.png`), Buffer.from(a.png, "base64"));
        if (b) writeFileSync(join(out, `${name}-work.png`), Buffer.from(b.png, "base64"));
        if (d?.marked) writeFileSync(join(out, `${name}-marked.png`), Buffer.from(d.marked, "base64"));
      }
      if (!d && textSame) { console.log(`  same     ${name}`); continue; }
      failed = true;
      if (d) console.log(`  DIFFERS  ${name}: ${d.count} pixels${d.box ? ` in ${d.box.join(",")}` : ""}`);
      if (!textSame) console.log(`  DIFFERS  ${name}: text\n           ${ref}: ${a?.text}\n           work: ${b?.text}`);
    }
  }
  tab.close();
  console.log(failed ? `differences: see ${out}` : "the same at every step");
} catch (error) {
  console.error(error.message);
  failed = true;
} finally {
  finish(failed || flag("keep"));
}
process.exit(failed ? 1 : 0);
