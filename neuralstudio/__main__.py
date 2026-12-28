"""python -m neuralstudio: the same page as online, from this computer, with the other parts as they lie beside this folder. What the page needs is made
first if it is not there yet.

Programs of your own can take the place of the character creator and of the clothing at the start:

    python -m neuralstudio --creator http://localhost:8770/ --clothing http://localhost:8765/studio/

Each is opened while it answers; otherwise the studio's own is there. Their addresses stay on this computer."""

import argparse
import json
import posixpath
import subprocess
import sys
import threading
import urllib.error
import urllib.request
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote

from .parts import BESIDE, REPOS, ROOT

SITE = ROOT / "site"
KINDS = {".mjs": "text/javascript", ".js": "text/javascript", ".webp": "image/webp", ".webmanifest": "application/manifest+json"}


def answers(address):
    """whether a program is there: any answer will do, also one that asks for a key first"""
    try:
        urllib.request.urlopen(address, timeout=1).close()
    except urllib.error.HTTPError:
        return True
    except OSError:
        return False
    return True


def address(text):
    if not text.startswith(("http://", "https://")):
        raise argparse.ArgumentTypeError("an address begins with http:// or https://")
    return text


class Handler(SimpleHTTPRequestHandler):
    programs = {}  # what takes the place of a way at the start: {'creator': address, 'clothing': address}
    extensions_map = SimpleHTTPRequestHandler.extensions_map | KINDS

    def translate_path(self, path):
        """/NeuralStudio/ is the site, and beside it are the other parts, as online. Whatever else lies beside this folder is nobody's business"""
        name = posixpath.normpath("/" + unquote(path.split("?")[0].split("#")[0])).lstrip("/")  # first of all what `..` and %2e stand for
        part, _, inside = name.partition("/")
        folder = SITE if part == "NeuralStudio" else BESIDE / part if part in REPOS else None
        if folder is None:
            return str(SITE / "nothing")
        file = str(folder / inside)
        return file + "/" if path.endswith("/") else file

    def do_GET(self):
        if self.path.split("?")[0] == "/NeuralStudio/programs.json":
            data = json.dumps({k: v for k, v in self.programs.items() if answers(v)}).encode()
            self.send_response(200)
            for k, v in (("Content-Type", "application/json"), ("Content-Length", str(len(data))), ("Cache-Control", "no-store")):
                self.send_header(k, v)
            self.end_headers()
            return self.wfile.write(data)
        if self.path.split("?")[0] != "/":
            return super().do_GET()
        self.send_response(302)
        self.send_header("Location", "/NeuralStudio/")
        self.end_headers()

    def log_message(self, *_):
        pass


def main():
    a = argparse.ArgumentParser(prog="python -m neuralstudio", description=__doc__)
    a.add_argument("--port", type=int, default=8000, help="0: any that is free")
    a.add_argument("--build", action="store_true", help="put the page together again, after a change")
    a.add_argument("--no-open", action="store_true", help="do not open the browser")
    a.add_argument("--creator", type=address, metavar="ADDRESS", help="a program of your own that the character creator opens")
    a.add_argument("--clothing", type=address, metavar="ADDRESS", help="a program of your own that the clothing opens")
    a = a.parse_args()
    Handler.programs = {k: getattr(a, k) for k in ("creator", "clothing") if getattr(a, k)}
    if a.build or not (SITE / "web/parts.js").is_file():
        made = ROOT / "build/moves"
        subprocess.run([sys.executable, str(ROOT / "tools/build_site.py"), *(["--moves", str(made)] if made.is_dir() else [])], check=True)
    with ThreadingHTTPServer(("127.0.0.1", a.port), Handler) as server:
        here = f"http://localhost:{server.server_port}/NeuralStudio/"
        print(f"The studio is at {here}   (Ctrl+C ends it)", flush=True)
        if not a.no_open:
            threading.Timer(0.5, webbrowser.open, (here,)).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print()


if __name__ == "__main__":
    main()
