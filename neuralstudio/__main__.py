"""python -m neuralstudio: the same page as online, from this computer. It is put together first if it is not there yet."""

import argparse
import functools
import subprocess
import sys
import threading
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

from .parts import ROOT

SITE = ROOT / "site"
KINDS = {".mjs": "text/javascript", ".js": "text/javascript", ".webp": "image/webp", ".webmanifest": "application/manifest+json"}


class Handler(SimpleHTTPRequestHandler):
    extensions_map = SimpleHTTPRequestHandler.extensions_map | KINDS

    def log_message(self, *_):
        pass


def main():
    a = argparse.ArgumentParser(prog="python -m neuralstudio", description=__doc__)
    a.add_argument("--port", type=int, default=8000, help="0: any that is free")
    a.add_argument("--build", action="store_true", help="put the page together again, after a change")
    a.add_argument("--no-open", action="store_true", help="do not open the browser")
    a = a.parse_args()
    if a.build or not (SITE / "files.json").is_file():
        made = ROOT / "build/moves"
        subprocess.run([sys.executable, str(ROOT / "tools/build_site.py"), *(["--moves", str(made)] if made.is_dir() else [])], check=True)
    with ThreadingHTTPServer(("127.0.0.1", a.port), functools.partial(Handler, directory=SITE)) as server:
        address = f"http://localhost:{server.server_port}/"
        print(f"The studio is at {address}   (Ctrl+C ends it)", flush=True)
        if not a.no_open:
            threading.Timer(0.5, webbrowser.open, (address,)).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print()


if __name__ == "__main__":
    main()
