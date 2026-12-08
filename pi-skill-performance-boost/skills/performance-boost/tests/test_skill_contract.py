import re
import unittest
from pathlib import Path


SKILL_DIR = Path(__file__).resolve().parents[1]
PACKAGE_ROOT = SKILL_DIR.parents[1]
SKILL = SKILL_DIR / "SKILL.md"
PROFILING = SKILL_DIR / "references" / "profiling.md"


def frontmatter(text):
    match = re.match(r"^---\n([\s\S]*?)\n---\n", text)
    assert match, "missing frontmatter"
    return match.group(1)


class PerformanceBoostSkillContractTests(unittest.TestCase):
    def test_frontmatter_is_model_invocable(self):
        meta = frontmatter(SKILL.read_text(encoding="utf-8"))
        self.assertRegex(meta, r"(?m)^name: performance-boost$")
        self.assertRegex(meta, r"(?m)^description: Diagnose and fix slow code")
        self.assertNotIn("disable-model-invocation", meta)
        self.assertFalse((SKILL_DIR / "agents" / "openai.yaml").exists())

    def test_neon_is_limited_to_the_ambitious_mode(self):
        text = SKILL.read_text(encoding="utf-8")
        default_mode, marker, ambitious = text.partition("## Ambitious speedup\n")
        self.assertEqual(marker, "## Ambitious speedup\n")
        self.assertIn("only when the user names this skill or explicitly asks for a major, multi-x speedup", default_mode)
        self.assertIn("do not delegate to another model", default_mode)
        self.assertIn("Gemini Neon", ambitious)
        self.assertIn("Report unavailable model access", ambitious)
        self.assertIn("the host's model guidance sets", ambitious)

    def test_skill_carries_no_personal_host_setup(self):
        text = SKILL.read_text(encoding="utf-8")
        for personal in ["~/.dotfiles", "Firstpick", "Gemini 4 Neon", "model-notes/"]:
            self.assertNotIn(personal, text)

    def test_ambitious_workflow_keeps_its_measurement_contract(self):
        text = SKILL.read_text(encoding="utf-8")
        for phrase in [
            "Establish a reproducible baseline",
            "Treat it as a hypothesis, not a promised result",
            "Never obtain speed by skipping required checks",
            "an operation-count reduction is not proof of elapsed-time improvement",
            "speedup as baseline time divided by final time",
            "do not push, publish, merge, or dispatch hosted CI",
        ]:
            self.assertIn(phrase, text)

    def test_profiling_reference_is_linked_and_complete(self):
        text = SKILL.read_text(encoding="utf-8")
        self.assertIn("(references/profiling.md)", text)
        reference = PROFILING.read_text(encoding="utf-8")
        for heading in [
            "## Profiling toolkits",
            "### Rust",
            "### TypeScript / React",
            "### Django / Python",
            "### Big-O Quick Reference",
            "### Rust-Specific",
            "### React/TypeScript-Specific",
            "### Django/Python-Specific",
            "## Trade-off analysis template",
            "## When not to optimize",
        ]:
            self.assertIn(heading, reference)
        for command in ["cargo flamegraph", "criterion_group!", "py-spy record", "React DevTools Profiler"]:
            self.assertIn(command, reference)
        self.assertEqual(reference.count("```") % 2, 0)

    def test_dropped_policies_stay_dropped(self):
        combined = SKILL.read_text(encoding="utf-8") + PROFILING.read_text(encoding="utf-8")
        self.assertNotIn("MEMORY.md", combined)
        self.assertNotIn("without asking", combined)
        self.assertNotIn("< 25", combined)
        self.assertNotIn("Arc skill", combined)
        self.assertNotIn("refactoring-advisor", combined)

    def test_relative_links_resolve(self):
        for path in [SKILL, PACKAGE_ROOT / "README.md", PACKAGE_ROOT / "TECHNICAL.md", PACKAGE_ROOT / "DEVELOPMENT.md"]:
            text = path.read_text(encoding="utf-8")
            self.assertEqual(text.count("```") % 2, 0, f"unbalanced fences in {path.name}")
            for target in re.findall(r"\]\(([^)#]+)(?:#[^)]*)?\)", text):
                if re.match(r"^[a-z][a-z\d+.-]*:", target):
                    continue
                self.assertTrue((path.parent / target).exists(), f"{path.name} link: {target}")


if __name__ == "__main__":
    unittest.main()
