"""Serve the repo for the web page, reloading the browser when web/ changes.

Run from anywhere in the repo:  uv run web/serve.py  [port, default 8000]
then open http://localhost:<port>/web/

Serves the repo root (the page reads ../data/) with caching off, plus an
event stream at /reload that index.html listens to: whenever a file in web/
changes, the stream sends an event and the page reloads itself.

POST /settings saves the page's settings as web/settings.json, which the page
loads at startup as its defaults. Saving it does not reload the page. Only a
JSON object sent as JSON from the page's own origin is saved, and the server
listens on this computer only, so no other site or machine can overwrite it.
"""

import json
import sys
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

WEB = Path(__file__).resolve().parent
ROOT = WEB.parent
SETTINGS = WEB / "settings.json"
POLL = 0.3  # seconds between checks of web/


def stamp():
    """Latest modification time of any file in web/, settings.json aside.

    Editors create and delete temporary files as they save; one that is gone
    between being listed and being looked at is skipped.
    """
    latest = 0
    for p in WEB.rglob("*"):
        try:
            if p != SETTINGS and p.is_file():
                latest = max(latest, p.stat().st_mtime)
        except FileNotFoundError:
            pass
    return latest


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        if self.path != "/reload":
            return super().do_GET()
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        last = stamp()
        try:
            while True:
                time.sleep(POLL)
                try:
                    now = stamp()
                except OSError:   # a folder gone mid-scan: look again next time
                    continue
                if now != last:
                    last = now
                    self.wfile.write(b"data: reload\n\n")
                else:
                    self.wfile.write(b": ping\n\n")  # notices a closed tab
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_POST(self):
        if self.path != "/settings":
            return self.send_error(404)
        # Another site can make the browser post here, but only as a "simple"
        # request (no JSON content type) and with its own Origin.
        origin = self.headers.get("Origin")
        if origin is not None and urlsplit(origin).netloc != self.headers.get("Host"):
            return self.send_error(403, "settings come from the page only")
        if self.headers.get_content_type() != "application/json":
            return self.send_error(415, "settings must be sent as JSON")
        try:
            settings = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        except (TypeError, ValueError):
            return self.send_error(400, "settings must be JSON")
        if not isinstance(settings, dict):
            return self.send_error(400, "settings must be a JSON object")
        SETTINGS.write_text(json.dumps(settings, indent=2) + "\n")
        self.send_response(204)
        self.end_headers()

    def log_message(self, format, *args):
        # (a request too garbled to parse has no path)
        if getattr(self, "path", None) != "/reload":
            super().log_message(format, *args)


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    server = ThreadingHTTPServer(("127.0.0.1", port), partial(Handler, directory=ROOT))
    server.daemon_threads = True
    print(f"http://localhost:{port}/web/  (reloads on changes in web/)")
    server.serve_forever()
