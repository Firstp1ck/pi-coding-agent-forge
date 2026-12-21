import json
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


SKILL_DIR = Path(__file__).resolve().parents[1]
PACKAGE_ROOT = SKILL_DIR.parents[1]
SKILL = SKILL_DIR / "SKILL.md"
REFERENCES = SKILL_DIR / "references"
SCRIPT = SKILL_DIR / "scripts" / "check_scope.py"
ROUTING = PACKAGE_ROOT / "tests" / "routing" / "subagent-governance.json"
MODEL_ID = re.compile(r"(?i)\b(?:gpt|claude|gemini|grok|llama|sonnet|haiku|opus)-\d")
HARNESS_SYNTAX = ("subagent(", "subagent_wait", "contact_supervisor", "intercom", "retrySafety", "/subagents")


class SkillText(unittest.TestCase):
    def test_frontmatter_and_size(self):
        text = SKILL.read_text(encoding="utf-8")
        self.assertRegex(text, r"\A---\nname: subagent-governance\ndescription: \S.+\nlicense: MIT\n")
        self.assertLess(len(text.encode()), 8000, "move detail to references")

    def test_linked_files_exist(self):
        for path in [SKILL, *REFERENCES.glob("*.md")]:
            for link in re.findall(r"\]\(([^)#]+)\)", path.read_text(encoding="utf-8")):
                self.assertTrue((path.parent / link).is_file(), f"{path.name}: {link}")

    def test_finding_states_are_the_same_everywhere(self):
        contracts = (REFERENCES / "WORKER-AND-REVIEW-CONTRACTS.md").read_text(encoding="utf-8")
        for state in ["accepted", "rejected", "deferred", "needs verification"]:
            self.assertIn(f"`{state}`", SKILL.read_text(encoding="utf-8"))
            self.assertIn(f"**{state}:**", contracts)

    def test_harness_syntax_stays_in_the_pi_adapter(self):
        for path in [SKILL, REFERENCES / "WORKER-AND-REVIEW-CONTRACTS.md", REFERENCES / "RETRY-AND-RECOVERY.md"]:
            for term in HARNESS_SYNTAX:
                self.assertNotIn(term, path.read_text(encoding="utf-8"), path.name)

    def test_no_model_ids_private_paths_or_secrets(self):
        private_path = re.compile(r"/(?:home|Users)/[A-Za-z0-9._-]+")
        secret = re.compile(r"(?:sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16})")
        for path in PACKAGE_ROOT.rglob("*"):
            if path.is_file() and path.suffix in {".md", ".json", ".py"}:
                text = path.read_text(encoding="utf-8")
                for name, pattern in {"model id": MODEL_ID, "private path": private_path, "secret": secret}.items():
                    self.assertIsNone(pattern.search(text), f"{name} in {path.relative_to(PACKAGE_ROOT)}")


class Package(unittest.TestCase):
    def test_every_skill_file_ships(self):
        package = json.loads((PACKAGE_ROOT / "package.json").read_text(encoding="utf-8"))
        self.assertEqual(package["pi"], {"skills": ["./skills"]})
        self.assertNotIn("dependencies", package)
        shipped = {entry for entry in package["files"] if not entry.startswith("!")}
        for path in SKILL_DIR.rglob("*"):
            if path.is_file() and "__pycache__" not in path.parts:
                self.assertIn(str(path.relative_to(PACKAGE_ROOT)), shipped)
        for entry in shipped:
            self.assertTrue((PACKAGE_ROOT / entry).is_file(), entry)

    def test_routing_fixture_has_positive_negative_and_ambiguous_cases(self):
        fixture = json.loads(ROUTING.read_text(encoding="utf-8"))
        self.assertEqual(fixture["skill"], SKILL_DIR.name)
        self.assertGreaterEqual(len(fixture["should_trigger"]), 3)
        self.assertGreaterEqual(len(fixture["should_not_trigger"]), 5)
        self.assertGreaterEqual(len(fixture["ambiguous"]), 2)
        self.assertFalse(set(fixture["should_trigger"]) & set(fixture["should_not_trigger"]))
        for case in fixture["ambiguous"]:
            self.assertIn(SKILL_DIR.name, case["candidate_skills"])
            self.assertEqual(case["review_status"], "reviewed")


class CheckScope(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.repo = Path(temp.name)
        self.git("init", "-q", "-b", "main")
        self.write("src/billing/a.py", "one\ntwo\nthree\n")
        self.write("package.json", "{}\n")
        self.commit()
        self.git("checkout", "-qb", "work")

    def git(self, *args):
        subprocess.run(["git", "-C", str(self.repo), "-c", "user.name=t", "-c", "user.email=t@example.invalid", *args],
                       check=True, capture_output=True)

    def write(self, name, text):
        path = self.repo / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)

    def commit(self):
        self.git("add", "-A")
        self.git("commit", "-qm", "change")

    def check(self, *allow, base="main"):
        args = [a for pattern in allow for a in ("--allow", pattern)]
        r = subprocess.run([sys.executable, "-B", str(SCRIPT), str(self.repo), "--base", base, *args],
                           capture_output=True, text=True, timeout=60)
        return r.returncode, json.loads(r.stdout) if r.stdout else None

    def test_changes_inside(self):
        self.write("src/billing/deep/new file.py", "x\n")
        self.commit()
        self.assertEqual(self.check("src/billing/**")[0], 0)
        self.assertEqual(self.check("src/billing/")[0], 0)
        self.assertEqual(self.check("src/billing/*.py")[1]["outside"], ["src/billing/deep/new file.py"])

    def test_committed_staged_and_untracked_changes_outside(self):
        self.write("package.json", '{"a": 1}\n')
        self.commit()
        self.write("staged.txt", "x\n")
        self.git("add", "staged.txt")
        self.write("untracked.txt", "x\n")
        code, data = self.check("src/billing/**")
        self.assertEqual((code, data["outside"]), (1, ["package.json", "staged.txt", "untracked.txt"]))

    def test_rename_out_of_the_boundary(self):
        self.git("mv", "src/billing/a.py", "a.py")
        self.assertEqual(self.check("src/billing/**")[1]["outside"], ["a.py"])

    def test_later_commits_on_the_base_are_not_blamed(self):
        self.git("checkout", "-q", "main")
        self.write("other.txt", "x\n")
        self.commit()
        self.git("checkout", "-q", "work")
        self.assertEqual(self.check("src/**")[0], 0)

    def test_unknown_base(self):
        self.assertEqual(self.check("src/**", base="nope")[0], 2)


if __name__ == "__main__":
    unittest.main()
