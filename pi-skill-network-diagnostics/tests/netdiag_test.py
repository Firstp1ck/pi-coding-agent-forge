"""Run with: python3 -m unittest discover -s tests -p '*_test.py'. Uses loopback only."""
import importlib.util
import json
import pathlib
import socket
import subprocess
import sys
import unittest
from unittest import mock

sys.dont_write_bytecode = True
SCRIPT = pathlib.Path(__file__).parents[1] / "skills/network-diagnostics/scripts/netdiag.py"
spec = importlib.util.spec_from_file_location("netdiag", SCRIPT)
netdiag = importlib.util.module_from_spec(spec)
spec.loader.exec_module(netdiag)


class Loopback(unittest.TestCase):
    def setUp(self):
        self.server = socket.create_server(("127.0.0.1", 0))
        self.port = self.server.getsockname()[1]
        self.addCleanup(self.server.close)

    def test_open_port(self):
        report = netdiag.diagnose("127.0.0.1", self.port)
        self.assertIsNone(report["first_failure"])

    def test_closed_port_is_refused(self):
        self.server.close()
        report = netdiag.diagnose("127.0.0.1", self.port)
        self.assertEqual(report["first_failure"], "tcp-refused")

    def test_plain_service_fails_the_tls_check(self):
        self.server.close()
        code = ("import socket,sys\ns=socket.create_server(('127.0.0.1',0));print(s.getsockname()[1],flush=True)\n"
                "for _ in range(2):\n c,_a=s.accept();c.sendall(b'hello\\r\\n');c.close()")
        child = subprocess.Popen([sys.executable, "-c", code], stdout=subprocess.PIPE, text=True)
        self.addCleanup(child.wait)
        self.addCleanup(child.stdout.close)
        self.addCleanup(child.kill)
        report = netdiag.diagnose("127.0.0.1", int(child.stdout.readline()), want_tls=True)
        self.assertEqual(report["first_failure"], "tls")


class Decisions(unittest.TestCase):
    def report(self, addresses, tcp, route="ok"):
        with mock.patch.object(netdiag, "names", return_value=({}, addresses)), \
                mock.patch.object(netdiag, "connect", side_effect=[{"result": r} for r in tcp]), \
                mock.patch.object(netdiag, "path", return_value={"status": route}):
            return netdiag.diagnose("host", 80)

    def test_layers(self):
        self.assertEqual(self.report([], [])["first_failure"], "name")
        self.assertEqual(self.report(["a"], ["timeout"])["first_failure"], "tcp-timeout")
        self.assertEqual(self.report(["a"], ["ehostunreach"], "failed")["first_failure"], "route")
        self.assertEqual(self.report(["a"], ["econnreset"])["first_failure"], "tcp-other")

    def test_open_port_wins_over_a_failed_route_check(self):
        self.assertIsNone(self.report(["a"], ["open"], "failed")["first_failure"])

    def test_one_broken_address_is_reported(self):
        report = self.report(["a", "b"], ["timeout", "open"])
        self.assertIsNone(report["first_failure"])
        self.assertEqual(report["partly_failing"], {"a": "tcp-timeout"})


class Parsing(unittest.TestCase):
    def test_dig(self):
        text = (";; ->>HEADER<<- opcode: QUERY, status: NOERROR, id: 1\n"
                "www.x.test.\t11\tIN\tCNAME\tx.test.\nx.test.\t11\tIN\tA\t10.0.0.1\n")
        self.assertEqual(netdiag.parse_dig(text), {"status": "NOERROR", "addresses": ["10.0.0.1"]})
        self.assertEqual(netdiag.parse_dig(";; no servers could be reached")["status"], "NO-ANSWER")


class CommandLine(unittest.TestCase):
    def test_wrong_usage(self):
        for args in (["https://x.test"], ["x.test", "0"], ["-x"], ["x.test", "--dns", "dns.test"]):
            r = subprocess.run([sys.executable, str(SCRIPT), *args], capture_output=True, text=True, timeout=30)
            self.assertEqual(r.returncode, 2, args)

    def test_runs_from_stdin(self):
        r = subprocess.run([sys.executable, "-", "127.0.0.1", "1"], input=SCRIPT.read_text(), capture_output=True, text=True, timeout=30)
        self.assertEqual((r.returncode, json.loads(r.stdout)["first_failure"]), (1, "tcp-refused"))


if __name__ == "__main__":
    unittest.main()
