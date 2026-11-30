"""Check the PTY oracle without starting a host. Run with Python 3."""
import ast
from pathlib import Path
import time
import unittest


class StartupMessages(unittest.TestCase):
    def test_both_bounded_failures_are_recognized(self):
        source = ast.parse(Path(__file__).with_name("verify-host.py").read_text())
        wait = next(node for node in source.body if isinstance(node, ast.FunctionDef) and node.name == "wait")
        messages = ("exited before startup", "Timed out waiting for Pi Web UI startup")
        for message in messages:
            with self.subTest(message=message):
                scope = {"time": time, "pump": lambda: None, "raw": bytearray(("native: " + message).encode())}
                exec(compile(ast.Module(body=[wait], type_ignores=[]), "verify-host.py:wait", "exec"), scope)
                scope["wait"](messages, timeout=0.01)

    def test_unrelated_notification_is_not_success(self):
        source = ast.parse(Path(__file__).with_name("verify-host.py").read_text())
        wait = next(node for node in source.body if isinstance(node, ast.FunctionDef) and node.name == "wait")
        scope = {"time": time, "pump": lambda: None, "raw": bytearray(b"Online: yes")}
        exec(compile(ast.Module(body=[wait], type_ignores=[]), "verify-host.py:wait", "exec"), scope)
        with self.assertRaises(AssertionError):
            scope["wait"](("exited before startup", "Timed out waiting for Pi Web UI startup"), timeout=0.01)


if __name__ == "__main__":
    unittest.main()
