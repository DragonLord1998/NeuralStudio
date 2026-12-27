"""python -m neuralstudio: the same page as online, from this computer, with the other parts as they lie beside this folder. What the page needs is made
first if it is not there yet."""

import argparse
import posixpath
import subprocess
import sys
import threading
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote

from .parts import BESIDE, REPOS, ROOT

SITE = ROOT / "site"
KINDS = {".mjs": "text/javascript", ".js": "text/javascript", ".webp": "image/webp", ".webmanifest": "application/manifest+json"}


class Handler(SimpleHTTPRequestHandler):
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
    a = a.parse_args()
    if a.build or not (SITE / "web/parts.js").is_file():
        made = ROOT / "build/moves"
        subprocess.run([sys.executable, str(ROOT / "tools/build_site.py"), *(["--moves", str(made)] if made.is_dir() else [])], check=True)
    with ThreadingHTTPServer(("127.0.0.1", a.port), Handler) as server:
        address = f"http://localhost:{server.server_port}/NeuralStudio/"
        print(f"The studio is at {address}   (Ctrl+C ends it)", flush=True)
        if not a.no_open:
            threading.Timer(0.5, webbrowser.open, (address,)).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print()


if __name__ == "__main__":
    main()
