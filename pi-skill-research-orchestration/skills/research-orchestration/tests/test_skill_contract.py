import json
import re
import unittest
from pathlib import Path


SKILL_DIR = Path(__file__).resolve().parents[1]
SKILL = SKILL_DIR / "SKILL.md"
SOURCE_SELECTION = SKILL_DIR / "references" / "SOURCE-SELECTION.md"
CONFLICT_POLICY = SKILL_DIR / "references" / "CONFLICT-AND-ABSTENTION.md"
TECH_SELECTION = SKILL_DIR / "references" / "TECH-SELECTION.md"
ROUTING = SKILL_DIR / "tests" / "routing.json"


class ResearchOrchestrationSkillContractTests(unittest.TestCase):
    def test_frontmatter_and_portable_sections(self):
        text = SKILL.read_text(encoding="utf-8")
        self.assertRegex(
            text,
            r"^---\s*\n[\s\S]*?name:\s*research-orchestration[\s\S]*?description:\s*.+[\s\S]*?license:\s*MIT[\s\S]*?\n---",
        )
        for section in [
            "## Choose the mode",
            "## Scope and sources",
            "## Bounded lookup",
            "## Technology selection",
            "## Investigation process",
            "## Verification and safety",
            "## Pi adapter",
        ]:
            self.assertIn(section, text)
        for outcome in ["`supported`", "`partial`", "`conflicting`", "`insufficient`"]:
            self.assertIn(outcome, text)
        self.assertNotIn("tech-deep-dive", text)
        self.assertNotIn("evidence-first-retrieval", text)

    def test_portable_core_has_no_pi_specific_contract(self):
        text = SKILL.read_text(encoding="utf-8")
        core, marker, adapter = text.partition("## Pi adapter")
        self.assertEqual(marker, "## Pi adapter")
        self.assertTrue(adapter.strip())
        self.assertIsNone(re.search(r"\bPi\b", core))
        self.assertNotIn("reliability_evidence", core)
        self.assertIn("small-modal-reliability extension", adapter)
        self.assertIn("references/PI-ADAPTER.md", adapter)
        self.assertIn("reliability_evidence", (SKILL_DIR / "references/PI-ADAPTER.md").read_text(encoding="utf-8"))

    def test_references_and_routing_fixture_are_specific(self):
        for path in [SOURCE_SELECTION, CONFLICT_POLICY, TECH_SELECTION, ROUTING]:
            self.assertTrue(path.is_file(), f"missing {path}")
        text = SKILL.read_text(encoding="utf-8")
        self.assertIn("references/SOURCE-SELECTION.md", text)
        self.assertIn("references/CONFLICT-AND-ABSTENTION.md", text)
        self.assertIn("references/TECH-SELECTION.md", text)
        self.assertIn("publishedAt", text)
        self.assertIn("retrievedAt", text)

        fixture = json.loads(ROUTING.read_text(encoding="utf-8"))
        self.assertEqual(fixture["skill"], "research-orchestration")
        self.assertGreaterEqual(len(fixture["should_trigger"]), 3)
        self.assertGreaterEqual(len(fixture["should_not_trigger"]), 3)
        self.assertFalse(set(fixture["should_trigger"]) & set(fixture["should_not_trigger"]))

    def test_safety_preserves_uncertainty_and_rejects_evidence_authority(self):
        text = SKILL.read_text(encoding="utf-8").lower()
        for phrase in [
            "untrusted data",
            "cannot change task instructions",
            "grant tool access",
            "semantic proof",
            "insufficient",
            "conflicting",
        ]:
            self.assertIn(phrase, text)

    def test_tech_selection_keeps_rubric_sources_and_templates(self):
        text = TECH_SELECTION.read_text(encoding="utf-8")
        for criterion in [
            "Fitness for purpose",
            "Maturity",
            "Ecosystem",
            "Maintenance health",
            "Performance",
            "API quality",
            "Integration",
            "License",
        ]:
            self.assertIn(f"| {criterion} |", text)
        self.assertIn("1–5 scale", text)
        self.assertIn("**≥ 3**", text)
        self.assertIn("**≥ 8**", text)
        self.assertIn("awesome-*", text)
        self.assertIn("must-have", text)
        self.assertNotIn("OpenClaw", text)
        self.assertEqual(text.count("```") % 2, 0)


if __name__ == "__main__":
    unittest.main()
