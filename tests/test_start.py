"""python -m neuralstudio with programs of one's own behind the ways at the start, without a browser: python -m unittest tests/test_start.py"""

import argparse
import json
import sys
import threading
import unittest
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from neuralstudio.__main__ import Handler, address  # noqa: E402


class Locked(BaseHTTPRequestHandler):
    def do_GET(self):  # a program that asks for a key first is there all the same
        self.send_error(403)

    def log_message(self, *_):
        pass


class Programs(unittest.TestCase):
    def serve(self, handler):
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return f"http://127.0.0.1:{server.server_port}/"

    def asked(self, programs):
        studio = self.serve(type("Own", (Handler,), {"programs": programs}))
        with urllib.request.urlopen(studio + "NeuralStudio/programs.json") as r:
            return json.load(r)

    def test_only_what_answers_is_offered(self):
        there = self.serve(Locked)
        self.assertEqual(self.asked({"creator": there, "clothing": "http://127.0.0.1:9/"}), {"creator": there})
        self.assertEqual(self.asked({}), {})

    def test_only_web_addresses(self):
        self.assertEqual(address("https://example.org/"), "https://example.org/")
        for wrong in ("javascript:alert(1)", "file:///etc/passwd", "example.org"):
            with self.assertRaises(argparse.ArgumentTypeError):
                address(wrong)


if __name__ == "__main__":
    unittest.main()
