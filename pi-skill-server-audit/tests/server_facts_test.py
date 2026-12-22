"""Run with: python3 -m unittest discover -s tests -p '*_test.py'"""
import importlib.util
import json
import pathlib
import subprocess
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True
SCRIPT = pathlib.Path(__file__).parents[1] / "skills/server-audit/scripts/server_facts.py"
spec = importlib.util.spec_from_file_location("server_facts", SCRIPT)
facts = importlib.util.module_from_spec(spec)
spec.loader.exec_module(facts)


class Parsers(unittest.TestCase):
    def test_reach(self):
        for address, expected in {"0.0.0.0": "all-interfaces", "*": "all-interfaces", "[::]": "all-interfaces",
                                  "127.0.0.53%lo": "loopback", "[::1]": "loopback", "[::ffff:127.0.0.1]": "loopback",
                                  "192.168.1.5": "private", "100.90.1.2": "vpn-or-cgnat", "224.0.0.251": "multicast",
                                  "8.8.8.8": "public", "name": "unknown"}.items():
            self.assertEqual(facts.reach(address), expected, address)

    def test_sshd_keeps_repeated_keys_and_drops_the_rest(self):
        got = facts.parse_sshd("port 22\nlistenaddress 0.0.0.0:22\nlistenaddress [::]:22\npasswordauthentication no\nciphers x\n")
        self.assertEqual(got, {"port": "22", "listenaddress": ["0.0.0.0:22", "[::]:22"], "passwordauthentication": "no"})

    def test_ss(self):
        text = ('tcp LISTEN 0 128 0.0.0.0:22 0.0.0.0:* users:(("sshd",pid=1,fd=3))\n'
                "tcp LISTEN 0 128 [::1]:631 [::]:*\n")
        first, second = facts.parse_ss(text)
        self.assertEqual((first["port"], first["reach"], first["process"]), ("22", "all-interfaces", "sshd"))
        self.assertEqual((second["address"], second["reach"], second["process"]), ("[::1]", "loopback", None))

    def test_docker_skips_unpublished_ports(self):
        rows = facts.parse_docker("db\t0.0.0.0:5432->5432/tcp, [::]:5432->5432/tcp\nweb\t127.0.0.1:8080->80/tcp\ninner\t6379/tcp\n")
        self.assertEqual([(r["container"], r["reach"]) for r in rows],
                         [("db", "all-interfaces"), ("db", "all-interfaces"), ("web", "loopback")])


class MissingTools(unittest.TestCase):
    def test_missing_tool_is_not_run(self):
        with tempfile.TemporaryDirectory() as empty:
            old, facts.PATH_DIRS = facts.PATH_DIRS, empty
            try:
                for check in (facts.ssh, facts.sockets, facts.firewall, facts.docker, facts.services):
                    result = check(False)
                    self.assertEqual(result["status"], "not-run", check.__name__)
                    self.assertIn("not installed", result["reason"])
            finally:
                facts.PATH_DIRS = old

    def test_unreadable_firewall_is_partial(self):
        with tempfile.TemporaryDirectory() as d:
            for name, body in {"ufw": "echo Status: active", "nft": "echo Operation not permitted >&2; exit 1"}.items():
                path = pathlib.Path(d, name)
                path.write_text(f"#!/bin/sh\n{body}\n")
                path.chmod(0o755)
            old, facts.PATH_DIRS = facts.PATH_DIRS, d
            try:
                result = facts.firewall(False)
            finally:
                facts.PATH_DIRS = old
            self.assertEqual(result["status"], "partial")
            self.assertEqual(result["rules"], {"ufw": "Status: active"})


class CommandLine(unittest.TestCase):
    def test_runs_from_stdin_and_rejects_unknown_options(self):
        good = subprocess.run([sys.executable, "-"], input=SCRIPT.read_text(), capture_output=True, text=True, timeout=120)
        self.assertIn(good.returncode, (0, 1), good.stderr)
        self.assertEqual(set(json.loads(good.stdout)), {"ssh", "sockets", "firewall", "docker", "users", "services"})
        bad = subprocess.run([sys.executable, str(SCRIPT), "--fix"], capture_output=True, text=True, timeout=30)
        self.assertEqual(bad.returncode, 2)


if __name__ == "__main__":
    unittest.main()
