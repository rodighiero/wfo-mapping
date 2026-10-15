// Serve the web page, reloading the browser when web/ changes.
//
// Run from anywhere in the repo:  npm start  (or node web/serve.js [port],
// default 8000), then open http://localhost:<port>/
//
// Serves web/ at the root and data/ at /data/ (the page reads ../data/,
// which from the root is /data/), with caching off, plus an event stream at /reload that index.html listens to: whenever a file in web/
// changes, the stream sends an event and the page reloads itself.
//
// POST /settings saves the page's settings as web/settings.json, which the page
// loads at startup as its defaults. Saving it does not reload the page. Only a
// JSON object sent as JSON from the page's own origin is saved, and the server
// listens on this computer only, so no other site or machine can overwrite it.
//
// Node's own modules only: nothing to install.

import { createReadStream, watch } from "node:fs";
import { stat, writeFile } from "node:fs/promises";
import { createServer, STATUS_CODES } from "node:http";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = dirname(fileURLToPath(import.meta.url));
const DATA = join(dirname(WEB), "data");
const SETTINGS = join(WEB, "settings.json");
const MAX_SETTINGS = 1 << 20; // bytes
const PING = 15000; // ms between pings on the reload stream
const SETTLE = 100; // ms to wait for an editor's save to finish

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  // served as is, not as Content-Encoding: the page unzips it itself
  ".gz": "application/gzip",
};

// The open reload streams, each told when a file in web/ changes,
// settings.json aside; a burst of changes, as an editor saves, makes one event.
const streams = new Set();
let pending = null;
watch(WEB, { recursive: true }, (_, name) => {
  if (name && join(WEB, name) === SETTINGS) return;
  clearTimeout(pending);
  pending = setTimeout(() => { for (const res of streams) res.write("data: reload\n\n"); }, SETTLE);
});
setInterval(() => { for (const res of streams) res.write(": ping\n\n"); }, PING).unref();

function log(req, status) {
  if (req.url !== "/reload") console.log(`${new Date().toISOString().slice(11, 19)} ${status} ${req.method} ${req.url}`);
}

function fail(req, res, status, message = STATUS_CODES[status]) {
  log(req, status);
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
  res.end(message + "\n");
}

function reload(req, res) {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
  res.write(": open\n\n");
  streams.add(res);
  req.on("close", () => streams.delete(res));
}

async function file(req, res) {
  const { pathname } = new URL(req.url, "http://localhost");
  // /data/… from data/, all else from web/
  const [base, rest] = pathname === "/data" || pathname.startsWith("/data/")
    ? [DATA, pathname.slice("/data".length)] : [WEB, pathname];
  let path;
  try {
    path = resolve(base, "." + decodeURIComponent(rest));
  } catch {
    return fail(req, res, 400);
  }
  if (path !== base && !path.startsWith(base + sep)) return fail(req, res, 403);
  let info;
  try {
    info = await stat(path);
    if (info.isDirectory()) {
      if (!pathname.endsWith("/")) {
        log(req, 301);
        res.writeHead(301, { Location: pathname + "/", "Cache-Control": "no-store" });
        return res.end();
      }
      path = join(path, "index.html");
      info = await stat(path);
    }
  } catch {
    return fail(req, res, 404);
  }
  if (!info.isFile()) return fail(req, res, 404);
  log(req, 200);
  res.writeHead(200, {
    "Content-Type": TYPES[extname(path).toLowerCase()] ?? "application/octet-stream",
    "Content-Length": info.size,
    "Cache-Control": "no-store",
  });
  if (req.method === "HEAD") return res.end();
  createReadStream(path).on("error", () => res.destroy()).pipe(res);
}

async function saveSettings(req, res) {
  // Another site can make the browser post here, but only as a "simple"
  // request (no JSON content type) and with its own Origin.
  const origin = req.headers.origin;
  if (origin !== undefined) {
    let host;
    try { host = new URL(origin).host; } catch {}
    if (host !== req.headers.host) return fail(req, res, 403, "settings come from the page only");
  }
  const type = (req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") return fail(req, res, 415, "settings must be sent as JSON");
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_SETTINGS) return fail(req, res, 413, "settings too large");
    chunks.push(chunk);
  }
  let settings;
  try {
    settings = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return fail(req, res, 400, "settings must be JSON");
  }
  if (settings === null || typeof settings !== "object" || Array.isArray(settings)) {
    return fail(req, res, 400, "settings must be a JSON object");
  }
  await writeFile(SETTINGS, JSON.stringify(settings, null, 2) + "\n");
  log(req, 204);
  res.writeHead(204, { "Cache-Control": "no-store" });
  res.end();
}

const server = createServer((req, res) => {
  const handled = req.method === "POST"
    ? req.url === "/settings" ? saveSettings(req, res) : fail(req, res, 404)
    : req.method === "GET" || req.method === "HEAD"
      ? req.url === "/reload" ? reload(req, res) : file(req, res)
      : fail(req, res, 405);
  Promise.resolve(handled).catch((error) => {
    console.error(error);
    if (!res.headersSent) fail(req, res, 500);
    else res.destroy();
  });
});

const port = Number(process.argv[2] ?? 8000);
server.listen(port, "127.0.0.1", () => {
  console.log(`http://localhost:${port}/  (reloads on changes in web/)`);
});
