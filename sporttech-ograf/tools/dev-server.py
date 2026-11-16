#!/usr/bin/env python3
"""
Dev server for the sporttech.io OGraf lower third. Python 3.9+, no dependencies.

Serves the graphic folder (so tools/preview.html works) and, at the same time, either

  --mock EVENT.json   replays a saved OVS event as if it were live: the newest
                      published routines are withheld and then published one by
                      one every --interval seconds (SSE + JSON, like a real OVS), or
  --proxy URL         forwards /events/... and /api/... to sporttech.io (or a local
                      OVS) and adds CORS headers, for renderers that block
                      cross-origin requests. Streams SSE through unchanged.

Examples
  python tools/dev-server.py --mock tools/sample-event.json
      → OVS URL for the graphic: http://localhost:8787/mock/ovs
  python tools/dev-server.py --proxy https://sporttech.io
      → OVS URL: http://localhost:8787/events/<event-id>/ovs
Open http://localhost:8787/tools/preview.html
"""
import argparse
import base64
import copy
import gzip
import json
import threading
import time
import urllib.request
import uuid
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class MockOVS:
    def __init__(self, path, withhold, interval):
        self.full = json.loads(Path(path).read_text(encoding="utf-8"))
        self.interval = interval
        frames = self.full.get("Frames", {})
        published = sorted(
            (fid for fid, f in frames.items() if f.get("State") in (3, 4) and f.get("LastPublishTime_G")),
            key=lambda fid: frames[fid]["LastPublishTime_G"],
        )
        self.queue = published[-withhold:] if withhold else []
        self.model = copy.deepcopy(self.full)
        for fid in self.queue:  # pretend these are still being judged
            self.model["Frames"][fid]["State"] = 2
        self.cond = threading.Condition()
        self.version = 0
        self.updates = []  # (version, patch)
        threading.Thread(target=self._publisher, daemon=True).start()

    def _publisher(self):
        while self.queue:
            time.sleep(self.interval)
            fid = self.queue.pop(0)
            frame = self.full["Frames"][fid]
            perf_id = str(frame.get("PerformanceID"))
            patch = {"Frames": {fid: {"State": frame["State"], "LastPublishTime_G": frame["LastPublishTime_G"]}}}
            perf = self.full.get("Performances", {}).get(perf_id)
            if perf:
                patch["Performances"] = {perf_id: {k: perf[k] for k in ("Rank_G", "MarkTTT_G") if k in perf}}
            with self.cond:
                self.model["Frames"][fid].update(patch["Frames"][fid])
                self.version += 1
                self.updates.append((self.version, patch))
                self.cond.notify_all()
            print(f"[mock] published frame {fid} ({len(self.queue)} left)", flush=True)

    def snapshot(self):
        with self.cond:
            return json.dumps(self.model), self.version


SSE_STYLE = "spec"


def frame(lines, style=None):
    """lines: list of 'field: value' strings for one event → wire format in the chosen style."""
    style = style or SSE_STYLE
    if style == "crlf":
        return "\r\n".join(lines) + "\r\n\r\n"
    if style == "single-newline":      # broken framing: no blank line between events
        return "\n".join(lines) + "\n"
    return "\n".join(lines) + "\n\n"


CORRUPT_GZIP = False
CHUNK_SIZE = 48 * 1024


def sse_chunked(text, chunk_size=None, b64gzip=True):
    """Encode like a real OVS with accept-b64-gzip (optional) + accept-sse-chunks."""
    if b64gzip:
        gz = gzip.compress(text.encode())
        if CORRUPT_GZIP:
            gz = gz[: len(gz) // 2]
        blob = ("BASE64/GZIP:" + base64.b64encode(gz).decode()).encode()
    else:
        blob = text.encode()
    chunk_size = chunk_size or CHUNK_SIZE
    if len(blob) <= chunk_size:
        return frame([f"data: {blob.decode()}"])
    parts = [blob[i:i + chunk_size] for i in range(0, len(blob), chunk_size)]
    cid = uuid.uuid4().hex
    return "".join(
        frame(["event: chunk", "data: " + json.dumps({"chunkId": cid, "total": len(parts), "index": i,
                                                     "payload": base64.b64encode(p).decode()})])
        for i, p in enumerate(parts))


class Handler(SimpleHTTPRequestHandler):
    mock: MockOVS = None
    proxy: str = None

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(ROOT), **kw)

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def guess_type(self, path):
        return "text/javascript" if str(path).endswith(".mjs") else super().guess_type(path)

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        if self.mock and self.path.startswith("/mock/ovs/api/event"):
            return self._mock_event()
        if self.proxy and (self.path.startswith("/events/") or self.path.startswith("/api/")):
            return self._proxy()
        return super().do_GET()

    def _mock_event(self):
        sse = "text/event-stream" in (self.headers.get("Accept") or "")
        text, version = self.mock.snapshot()
        if not sse:
            body = text.encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        try:
            b64 = "accept-b64-gzip=true" in self.path
            self.wfile.write(sse_chunked(text, b64gzip=b64).encode())
            self.wfile.flush()
            while True:
                with self.mock.cond:
                    self.mock.cond.wait(timeout=10)
                    new = [p for v, p in self.mock.updates if v > version]
                    version = self.mock.version
                out = "".join(sse_chunked(json.dumps(p), b64gzip=b64) for p in new) or frame(["data: {}"])  # heartbeat, like sporttech
                self.wfile.write(out.encode())
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _proxy(self):
        url = self.proxy.rstrip("/") + self.path
        headers = {k: v for k, v in self.headers.items() if k.lower() in ("accept", "if-none-match", "authorization")}
        headers["User-Agent"] = "sporttech-ograf-dev-proxy"
        try:
            resp = urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=60)
        except urllib.error.HTTPError as e:
            resp = e
        self.send_response(resp.status if hasattr(resp, "status") else resp.code)
        for k, v in resp.headers.items():
            if k.lower() in ("content-type", "etag"):
                self.send_header(k, v)
        self.end_headers()
        try:
            while True:
                chunk = resp.read1(65536) if hasattr(resp, "read1") else resp.read(65536)
                if not chunk:
                    break
                self.wfile.write(chunk)
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass

    def log_message(self, fmt, *args):
        if "/api/" in (args[0] if args else ""):
            super().log_message(fmt, *args)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=8787)
    ap.add_argument("--mock", help="saved OVS /api/event JSON to replay")
    ap.add_argument("--withhold", type=int, default=12, help="mock: how many latest routines to publish live")
    ap.add_argument("--interval", type=float, default=6, help="mock: seconds between publishes")
    ap.add_argument("--sse-style", choices=["spec", "crlf", "single-newline"], default="spec",
                    help="mock: SSE framing to emit (to test tolerance)")
    ap.add_argument("--chunk-kb", type=int, default=48, help="mock: split messages larger than this into chunk events (0 = never)")
    ap.add_argument("--corrupt-gzip", action="store_true", help="mock: send broken BASE64/GZIP (tests the plain-JSON fallback)")
    ap.add_argument("--proxy", help="upstream, e.g. https://sporttech.io or http://192.168.1.10:48145")
    a = ap.parse_args()
    global SSE_STYLE
    SSE_STYLE = a.sse_style
    global CORRUPT_GZIP
    CORRUPT_GZIP = a.corrupt_gzip
    global CHUNK_SIZE
    CHUNK_SIZE = a.chunk_kb * 1024 if a.chunk_kb > 0 else 1 << 62
    if a.mock:
        Handler.mock = MockOVS(a.mock, a.withhold, a.interval)
    Handler.proxy = a.proxy
    srv = ThreadingHTTPServer(("0.0.0.0", a.port), Handler)
    print(f"Preview:  http://localhost:{a.port}/tools/preview.html")
    if a.mock:
        print(f"Mock OVS: http://localhost:{a.port}/mock/ovs")
    if a.proxy:
        print(f"Proxy:    http://localhost:{a.port}/events/<event-id>/ovs  →  {a.proxy}")
    srv.serve_forever()


if __name__ == "__main__":
    main()
