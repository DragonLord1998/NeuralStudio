"""What the build does when a server refuses, breaks off or gives something else: with a server of its own, in a second.

python -m unittest tests/test_build.py"""

import hashlib
import sys
import tempfile
import threading
import unittest
from base64 import b64encode
from contextlib import redirect_stdout
from http.server import BaseHTTPRequestHandler, HTTPServer
from io import StringIO
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
import build_site  # noqa: E402

FILE = b"a wheel" * 1000
KNOWN = "sha256-" + b64encode(hashlib.sha256(FILE).digest()).decode()


class Fetched(unittest.TestCase):
    def setUp(self):
        self.answers, self.asked = [], 0  # what the server says one after the other: a number, "breaks off", or the file
        test = self

        class Server(BaseHTTPRequestHandler):
            def do_GET(self):
                test.asked += 1
                say = test.answers.pop(0) if test.answers else FILE
                self.send_response(say if isinstance(say, int) else 200)
                body = b"" if isinstance(say, int) else FILE if say == "breaks off" else say
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body[:100] if say == "breaks off" else body)

            def log_message(self, *_):
                pass

        server = HTTPServer(("127.0.0.1", 0), Server)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        folder = tempfile.TemporaryDirectory()
        self.address, self.folder, self.waited = f"http://127.0.0.1:{server.server_port}/a.whl", Path(folder.name) / "fetched", []
        for change in (
            mock.patch.dict(build_site.FETCHED, {"a.whl": (self.address, KNOWN)}),
            mock.patch.object(build_site.time, "sleep", self.waited.append),
        ):
            change.start()
            self.addCleanup(change.stop)
        for end in (folder.cleanup, server.server_close, server.shutdown):
            self.addCleanup(end)

    def fetch(self):
        with redirect_stdout(StringIO()):
            return build_site.fetched("a.whl", self.folder)

    def test_asks_again_after_two_refusals(self):
        for refusals in ([403, 403], [429, 503], ["breaks off", 500]):
            self.answers, self.asked = list(refusals), 0
            self.waited.clear()
            self.assertEqual(self.fetch(), FILE)
            self.assertEqual((self.asked, self.waited), (3, [3, 10]), refusals)
            self.fetch()
            self.assertEqual(self.asked, 3, "it is kept, and not fetched again")
            (self.folder / "a.whl").unlink()

    def test_gives_up_after_four_times_and_names_the_address(self):
        self.answers = [403] * 9
        with self.assertRaises(SystemExit) as end:
            self.fetch()
        self.assertEqual((self.asked, self.waited), (4, [3, 10, 30]))
        self.assertIn(self.address, str(end.exception))
        self.assertIn("403", str(end.exception))

    def test_does_not_ask_again_for_what_is_not_there(self):
        self.answers = [404]
        with self.assertRaises(SystemExit):
            self.fetch()
        self.assertEqual((self.asked, self.waited), (1, []))

    def test_another_file_is_never_taken(self):
        self.answers = [b"something else"]
        with self.assertRaisesRegex(SystemExit, "not the file it should be"):
            self.fetch()
        self.assertFalse((self.folder / "a.whl").exists())

    def test_nobody_answers(self):
        with mock.patch.dict(build_site.FETCHED, {"a.whl": ("http://127.0.0.1:9/a.whl", KNOWN)}), self.assertRaisesRegex(SystemExit, "127.0.0.1:9"):
            self.fetch()
        self.assertEqual(self.waited, [3, 10, 30])


if __name__ == "__main__":
    unittest.main()
