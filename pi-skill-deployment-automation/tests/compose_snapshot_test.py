"""Run with: python3 -m unittest discover -s tests -p '*_test.py'. Docker is replaced by a stub."""
import json
import os
import pathlib
import subprocess
import sys
import tempfile
import unittest

SCRIPT = pathlib.Path(__file__).parents[1] / "skills/deployment-automation/scripts/compose_snapshot.py"
STUB_BODY = """import os, pathlib, sys
root = pathlib.Path(os.environ["STUB"])
with (root / "calls").open("a", encoding="utf-8") as fh:
    fh.write(" ".join(sys.argv[1:]) + "\\n")
if sys.argv[1] == "ps":
    print("id1")
if sys.argv[1] == "inspect":
    print((root / "inspect.json").read_text(encoding="utf-8"))
"""


def container(service, image, directory, status="running", code=0, project="My_App", health=None):
    state = {"Status": status, "ExitCode": code}
    if health:
        state["Health"] = {"Status": health}
    prefix = "com.docker.compose."
    return {"Image": image, "State": state, "RestartCount": 0, "Mounts": [{"Name": "data"}],
            "Config": {"Image": service + ":latest", "Labels": {
                prefix + "project": project, prefix + "service": service, prefix + "oneoff": "False",
                prefix + "project.working_dir": directory,
                prefix + "project.config_files": str(pathlib.Path(directory) / "compose.yml")}}}


class Snapshot(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = pathlib.Path(temp.name)
        bin_dir = self.root / "bin"
        bin_dir.mkdir()
        if os.name == "nt":
            stub_py = bin_dir / "docker_stub.py"
            stub_py.write_text(STUB_BODY, encoding="utf-8")
            (bin_dir / "docker.cmd").write_text(
                f'@echo off\r\n"{sys.executable}" "{stub_py}" %*\r\n',
                encoding="utf-8",
            )
        else:
            docker_bin = bin_dir / "docker"
            docker_bin.write_text(f"#!{sys.executable}\n{STUB_BODY}", encoding="utf-8")
            docker_bin.chmod(0o755)
        self.project = self.root / "my app"
        self.project.mkdir()
        (self.project / "compose.yml").write_text("services: {}\n", encoding="utf-8")

    def run_script(self, containers):
        (self.root / "inspect.json").write_text(json.dumps(containers), encoding="utf-8")
        env = {**os.environ, "PATH": f"{self.root / 'bin'}{os.pathsep}{os.environ['PATH']}", "STUB": str(self.root)}
        r = subprocess.run([sys.executable, str(SCRIPT), "--project-directory", str(self.project), "--state-dir", str(self.root / "state")],
                           capture_output=True, text=True, env=env, timeout=30)
        return r.returncode, json.loads(r.stdout)

    def test_override_and_command_restore_the_running_images(self):
        code, out = self.run_script([container("web", "sha256:aa", str(self.project)),
                                     container("migrate", "sha256:bb", str(self.project), "exited")])
        self.assertEqual((code, out["warnings"]), (0, []))
        override = json.loads(pathlib.Path(out["override"]).read_text(encoding="utf-8"))
        tag = out["services"]["web"]["rollback_tag"]
        self.assertEqual(override["services"]["web"], {"image": tag, "pull_policy": "never"})
        self.assertIn(f"tag sha256:aa {tag}", (self.root / "calls").read_text(encoding="utf-8"))
        compose_path = str(self.project / "compose.yml")
        self.assertEqual(out["rollback_argv"][-1], "web", "a finished one-shot job must not be waited for")
        self.assertIn(compose_path, out["rollback_argv"])
        self.assertIn(out["override"], out["rollback_argv"])
        if os.name == "nt":
            self.assertIn(f"'-f' '{compose_path}' '-f' '{out['override']}'", out["rollback"])
            self.assertTrue(out["rollback"].endswith(" 'web'"))
        else:
            self.assertIn(f"-f '{compose_path}' -f {out['override']}", out["rollback"])
            self.assertTrue(out["rollback"].endswith(" web"), "a finished one-shot job must not be waited for")

    def test_gaps_are_reported(self):
        for broken in (container("web", "sha256:aa", str(self.project), "restarting", 1),
                       container("web", "sha256:aa", str(self.project), health="unhealthy")):
            code, out = self.run_script([broken])
            self.assertEqual((code, len(out["warnings"])), (1, 1))
        code, out = self.run_script([container("web", "sha256:aa", str(self.project)), container("web", "sha256:cc", str(self.project))])
        self.assertEqual(code, 1)
        self.assertIn("different images", out["warnings"][0])

    def test_nothing_to_save(self):
        code, out = self.run_script([container("web", "sha256:aa", "/elsewhere")])
        self.assertEqual((code, out["ok"]), (2, False))
        self.assertNotIn("tag", (self.root / "calls").read_text())

    def test_two_projects_in_one_directory_need_a_choice(self):
        code, out = self.run_script([container("web", "sha256:aa", str(self.project)),
                                     container("web", "sha256:aa", str(self.project), project="other")])
        self.assertEqual(code, 2)
        self.assertIn("choose one", out["error"])


if __name__ == "__main__":
    unittest.main()
