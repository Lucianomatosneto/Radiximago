import json, threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
conta = {"n": 0, "orthanc": 0}
class Auth(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path == "/conta":
            b = str(conta["n"]).encode(); self.send_response(200); self.end_headers(); self.wfile.write(b); return
        conta["n"] += 1
        uri = self.headers.get("X-Original-URI", "")
        ok = "9.9.9" not in uri
        self.send_response(204 if ok else 403); self.send_header("Set-Cookie", "access_token=novo"); self.send_header("Cache-Control", "no-store"); self.end_headers()
class Orth(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path == "/conta":
            b = str(conta["orthanc"]).encode(); self.send_response(200); self.end_headers(); self.wfile.write(b); return
        conta["orthanc"] += 1
        b = json.dumps([{"00080018": {"Value": ["x" * 50]}}] * 100).encode()
        self.send_response(404 if "/instances/404/" in self.path else 200); self.send_header("Content-Type", "application/dicom+json"); self.send_header("Cache-Control", "do-orthanc"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
threading.Thread(target=ThreadingHTTPServer(("127.0.0.1", 8777), Auth).serve_forever, daemon=True).start()
ThreadingHTTPServer(("127.0.0.1", 8778), Orth).serve_forever()
