"""Serve the repo for the web page, reloading the browser when web/ changes.

Run from anywhere in the repo:  uv run web/serve.py  [port, default 8000]
then open http://localhost:<port>/web/

Serves the repo root (the page reads ../data/) with caching off, plus an
event stream at /reload that index.html listens to: whenever a file in web/
changes, the stream sends an event and the page reloads itself.

POST /settings saves the page's settings as web/settings.json, which the page
loads at startup as its defaults. Saving it does not reload the page.
"""

import json
import sys
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

WEB = Path(__file__).resolve().parent
ROOT = WEB.parent
SETTINGS = WEB / "settings.json"
POLL = 0.3  # seconds between checks of web/


def stamp():
    """Latest modification time of any file in web/, settings.json aside."""
    return max((p.stat().st_mtime for p in WEB.rglob("*") if p.is_file() and p != SETTINGS), default=0)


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
                now = stamp()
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
        try:
            settings = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        except (TypeError, ValueError):
            return self.send_error(400, "settings must be JSON")
        SETTINGS.write_text(json.dumps(settings, indent=2) + "\n")
        self.send_response(204)
        self.end_headers()

    def log_message(self, format, *args):
        if self.path != "/reload":
            super().log_message(format, *args)


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    server = ThreadingHTTPServer(("", port), partial(Handler, directory=ROOT))
    server.daemon_threads = True
    print(f"http://localhost:{port}/web/  (reloads on changes in web/)")
    server.serve_forever()
