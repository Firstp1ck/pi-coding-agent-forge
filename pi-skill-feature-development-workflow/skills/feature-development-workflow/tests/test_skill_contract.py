import json
import re
import unittest
from pathlib import Path


SKILL_DIR = Path(__file__).resolve().parents[1]
PACKAGE_ROOT = SKILL_DIR.parents[1]
SKILL = SKILL_DIR / "SKILL.md"
CONTRACT = SKILL_DIR / "references" / "COMPLEX-FEATURE-CONTRACT.md"
ROUTING = PACKAGE_ROOT / "tests" / "routing" / "feature-development-workflow.json"
README = PACKAGE_ROOT / "README.md"
PACKAGE_JSON = PACKAGE_ROOT / "package.json"
LICENSE = PACKAGE_ROOT / "LICENSE"
MODEL_ID = re.compile(r"(?i)\b(?:gpt|claude|gemini|grok|llama|sonnet|haiku|opus)-\d")


class FeatureDevelopmentWorkflowContractTests(unittest.TestCase):
    def test_skill_frontmatter(self):
        text = SKILL.read_text(encoding="utf-8")
        self.assertRegex(
            text,
            r"^---\s*\n[\s\S]*?name:\s*feature-development-workflow[\s\S]*?description:\s*.+[\s\S]*?license:\s*MIT[\s\S]*?\n---",
        )
    def test_bundled_resources_and_metadata_exist(self):
        for path in [SKILL, CONTRACT, ROUTING, README, PACKAGE_JSON, LICENSE, Path(__file__)]:
            self.assertTrue(path.is_file(), f"missing {path.relative_to(PACKAGE_ROOT)}")

        package = json.loads(PACKAGE_JSON.read_text(encoding="utf-8"))
        self.assertEqual(package["name"], "@firstpick/pi-skill-feature-development-workflow")
        self.assertIn("pi-package", package["keywords"])
        self.assertEqual(package["pi"]["skills"], ["./skills"])
        self.assertNotIn("extensions", package["pi"])
        self.assertEqual(
            [entry for entry in package["files"] if not entry.startswith("!")],
            [
                "skills/feature-development-workflow/SKILL.md",
                "skills/feature-development-workflow/references/COMPLEX-FEATURE-CONTRACT.md",
                "skills/feature-development-workflow/tests/test_skill_contract.py",
                "tests/routing/feature-development-workflow.json",
                "README.md",
                "TECHNICAL.md",
                "DEVELOPMENT.md",
                "LICENSE",
            ],
        )

    def test_routing_fixture_has_positive_negative_and_ambiguous_cases(self):
        fixture = json.loads(ROUTING.read_text(encoding="utf-8"))
        self.assertEqual(fixture["skill"], "feature-development-workflow")
        self.assertGreaterEqual(len(fixture["should_trigger"]), 3)
        self.assertGreaterEqual(len(fixture["should_not_trigger"]), 5)
        self.assertGreaterEqual(len(fixture["ambiguous"]), 1)
        self.assertFalse(set(fixture["should_trigger"]) & set(fixture["should_not_trigger"]))
        for case in fixture["ambiguous"]:
            self.assertIn("prompt", case)
            self.assertIn("candidate_skills", case)
            self.assertIn("decision", case)
            self.assertIn("reason", case)
            self.assertEqual(case["review_status"], "reviewed")

    def test_package_has_no_private_paths_or_secret_markers(self):
        private_path = re.compile(r"/(?:home|Users)/[A-Za-z0-9._-]+")
        secret = re.compile(r"(?:sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16})")
        suffixes = {".md", ".json", ".py"}
        for path in PACKAGE_ROOT.rglob("*"):
            if path.is_file() and path.suffix in suffixes:
                text = path.read_text(encoding="utf-8")
                self.assertIsNone(private_path.search(text), f"private path in {path.relative_to(PACKAGE_ROOT)}")
                self.assertIsNone(secret.search(text), f"secret-like token in {path.relative_to(PACKAGE_ROOT)}")
                self.assertIsNone(MODEL_ID.search(text), f"volatile model id in {path.relative_to(PACKAGE_ROOT)}")

    def test_readme_discloses_disabled_by_default_lifecycle(self):
        text = README.read_text(encoding="utf-8").lower()
        self.assertIn("not installed or enabled automatically", text)
        self.assertIn("explicit authorization", text)
        self.assertIn("no npm runtime dependencies", text)


if __name__ == "__main__":
    unittest.main()
