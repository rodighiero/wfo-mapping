// Vite: serves web/ while developing (npm run dev, reloading a page whenever
// its files change) and builds it into dist/ for a static host (npm run
// build). A home page at the root (web/index.html) to choose between the two
// visualizations, the landscape at /landscape/ (web/landscape/) and the
// dendrogram at /dendrogram/ (web/dendrogram/), both reading web/shared/data.js,
// with a menu between them and home (web/shared/nav.css); what the two
// share, code and styles, in web/shared/.
//
// The pages find their data with new URL("../data/…", import.meta.url): in
// development the server below serves the web_ files from data/ at /data/, and
// the build copies them into dist/assets/ with a hash in their names, so a
// browser never pairs a cached file with another export's. The base is
// relative, so dist/ works at any path, such as GitHub Pages' /wfo-visualization/.
//
// While developing, /data/sweep/TAG.bin serves a layout of the UMAP sweep
// (data/sweep/, from scripts/umap_sweep.sh), which the landscape shows with
// ?umap=TAG; a build leaves them out.
//
// While developing, POST /settings saves the dendrogram's settings as
// web/dendrogram/settings.json, and POST /settings/landscape the landscape's
// as web/landscape/settings.json, which each loads at startup as its
// defaults.
// Saving it does not reload the page. Only a JSON object sent as JSON from the
// page's own origin is saved, and the server listens on this computer only, so
// no other site or machine can overwrite it. A built page has no such
// endpoint, and does not save them.

import { createReadStream } from "node:fs";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const DATA = fileURLToPath(new URL("data/", import.meta.url));
const SETTINGS = {
  "/": fileURLToPath(new URL("web/dendrogram/settings.json", import.meta.url)),
  "/landscape": fileURLToPath(new URL("web/landscape/settings.json", import.meta.url)),
};
const MAX_SETTINGS = 1 << 20; // bytes

function fail(res, status, message) {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end(message + "\n");
}

async function saveSettings(req, res, file) {
  // Another site can make the browser post here, but only as a "simple"
  // request (no JSON content type) and with its own Origin.
  const origin = req.headers.origin;
  if (origin !== undefined) {
    let host;
    try { host = new URL(origin).host; } catch {}
    if (host !== req.headers.host) return fail(res, 403, "settings come from the page only");
  }
  const type = (req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") return fail(res, 415, "settings must be sent as JSON");
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_SETTINGS) return fail(res, 413, "settings too large");
    chunks.push(chunk);
  }
  let settings;
  try {
    settings = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return fail(res, 400, "settings must be JSON");
  }
  if (settings === null || typeof settings !== "object" || Array.isArray(settings)) {
    return fail(res, 400, "settings must be a JSON object");
  }
  await writeFile(file, JSON.stringify(settings, null, 2) + "\n");
  res.statusCode = 204;
  res.end();
}

// /data/sweep/: the sweep's layouts, those with their .bin, as a JSON list of
// each one's tag, parameters and quality (from its .json), and `page` for
// the one data/web_landscape.bin is a copy of
async function listSweep(res) {
  const dir = DATA + "sweep/";
  let files = [];
  try { files = (await readdir(dir)).sort(); } catch { /* no sweep yet */ }
  const bins = new Set(files.filter((f) => f.endsWith(".bin")));
  const page = await readFile(DATA + "web_landscape.bin").catch(() => null);
  const list = (await Promise.all(files.filter((f) => f.endsWith(".json") && bins.has(f.slice(0, -5) + ".bin")).map(async (f) => {
    try {
      const { tag, params, quality } = JSON.parse(await readFile(dir + f, "utf8"));
      const bin = page && (await stat(dir + f.slice(0, -5) + ".bin")).size === page.length ? await readFile(dir + f.slice(0, -5) + ".bin") : null;
      return { tag, params, quality, page: Boolean(bin?.equals(page)) };
    } catch { return null; /* half written */ }
  }))).filter(Boolean);
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-cache");
  res.end(JSON.stringify(list));
}

// /data/web_… from data/, served as is (the .gz too: the page unzips it itself)
async function serveData(req, res, next) {
  const name = new URL(req.url, "http://localhost").pathname.slice(1);
  if (name === "sweep/") return listSweep(res);
  if (!/^(web_[\w.]+|sweep\/[\w.-]+\.bin)$/.test(name)) return next();
  let info;
  try { info = await stat(DATA + name); } catch { return next(); }
  res.setHeader("Content-Type", name.endsWith(".json") ? "application/json" : "application/octet-stream");
  res.setHeader("Content-Length", info.size);
  res.setHeader("Cache-Control", "no-cache");
  createReadStream(DATA + name).on("error", () => res.destroy()).pipe(res);
}

const devServer = {
  name: "wfo-dev-server",
  configureServer(server) {
    server.middlewares.use("/data", (req, res, next) => {
      if (req.method !== "GET" && req.method !== "HEAD") return next();
      serveData(req, res, next).catch(next);
    });
    server.middlewares.use("/settings", (req, res, next) => {
      const file = SETTINGS[new URL(req.url, "http://localhost").pathname];
      if (req.method !== "POST" || !file) return next();
      saveSettings(req, res, file).catch(next);
    });
  },
};

export default defineConfig({
  root: "web",
  base: "./",
  plugins: [devServer],
  // settings.json unwatched: saving it would reload the page (settings.js
  // names it, so Vite counts it among the page's files)
  server: { port: 8000, strictPort: true, watch: { ignored: Object.values(SETTINGS) } },
  build: {
    outDir: "../dist",
    rollupOptions: {
      input: {
        home: fileURLToPath(new URL("web/index.html", import.meta.url)),
        landscape: fileURLToPath(new URL("web/landscape/index.html", import.meta.url)),
        dendrogram: fileURLToPath(new URL("web/dendrogram/index.html", import.meta.url)),
      },
    },
    emptyOutDir: true,
    // the data stay files, however small, fetched like the rest
    assetsInlineLimit: 0,
  },
});
