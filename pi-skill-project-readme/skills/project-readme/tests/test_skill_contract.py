import json
import re
import unittest
from pathlib import Path


SKILL_DIR = Path(__file__).resolve().parents[1]
PACKAGE_ROOT = SKILL_DIR.parents[1]
REPO_ROOT = PACKAGE_ROOT.parent
SKILL = SKILL_DIR / "SKILL.md"
TEMPLATE = SKILL_DIR / "references" / "PROJECT-README-TEMPLATE.md"
TECHNICAL_TEMPLATE = SKILL_DIR / "references" / "PROJECT-TECHNICAL-TEMPLATE.md"
DEVELOPMENT_TEMPLATE = SKILL_DIR / "references" / "PROJECT-DEVELOPMENT-TEMPLATE.md"
SECTION_DECISIONS = SKILL_DIR / "references" / "SECTION-DECISIONS.md"
ROUTING = PACKAGE_ROOT / "tests" / "routing" / "project-readme.json"
README = PACKAGE_ROOT / "README.md"
TECHNICAL = PACKAGE_ROOT / "TECHNICAL.md"
DEVELOPMENT = PACKAGE_ROOT / "DEVELOPMENT.md"
PACKAGE_JSON = PACKAGE_ROOT / "package.json"
LICENSE = PACKAGE_ROOT / "LICENSE"

PACKAGE_NAME = "@firstpick/pi-skill-project-readme"
EXPECTED_FILES = [
    "skills/project-readme/SKILL.md",
    "skills/project-readme/references/PROJECT-README-TEMPLATE.md",
    "skills/project-readme/references/PROJECT-TECHNICAL-TEMPLATE.md",
    "skills/project-readme/references/PROJECT-DEVELOPMENT-TEMPLATE.md",
    "skills/project-readme/references/SECTION-DECISIONS.md",
    "skills/project-readme/scripts/check_readme.py",
    "skills/project-readme/tests/test_check_readme.py",
    "skills/project-readme/tests/test_skill_contract.py",
    "tests/routing/project-readme.json",
    "README.md",
    "TECHNICAL.md",
    "DEVELOPMENT.md",
    "LICENSE",
]
PRIVATE_PATH = re.compile(r"(?i)(?:[A-Z]:\\Users\\[^\\\s]+|/(?:home|Users)/[A-Za-z0-9._-]+)")
SECRET = re.compile(
    r"(?:sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|"
    r"(?i:(?:password|passwd|api[_ -]?key|secret|token)\s*[:=]\s*['\"]?[A-Za-z0-9/+_.-]{12,}))"
)
MODEL_ID = re.compile(r"(?i)\b(?:gpt|claude|gemini|grok|llama|sonnet|haiku|opus)-\d")


class ProjectReadmeContractTests(unittest.TestCase):
    def test_skill_states_the_boundaries_a_reader_relies_on(self):
        text = SKILL.read_text(encoding="utf-8")
        self.assertRegex(text, r"^---\nname: project-readme\ndescription: .+\nlicense: MIT\n")
        self.assertIsNone(re.search(r"\bPi\b", text), "the skill must stay portable")
        for phrase in [
            "Repository-local documentation rules win",
            "**User-oriented**",
            "**Developer/library-oriented**",
            "A README request does not authorize creating companion files.",
            "Approval for one does not approve the other",
            "silence is not approval",
            "**Review:** read-only.",
            "Capture needs that approval.",
            "scripts/check_readme.py",
        ]:
            with self.subTest(phrase=phrase):
                self.assertIn(phrase, text)

    def test_screenshot_option_is_consistent_across_guidance(self):
        for path in [SKILL, TEMPLATE, SECTION_DECISIONS, README, TECHNICAL, DEVELOPMENT]:
            with self.subTest(document=path.name):
                text = path.read_text(encoding="utf-8").lower()
                self.assertIn("agent capture", text)
                self.assertNotIn("generate, capture, or silently substitute", text)
                self.assertNotIn("does not invent or capture", text)
                self.assertNotIn("deployment, capture, generation", text)

    def test_companion_templates_keep_advanced_user_and_contributor_layers_separate(self):
        expected_headings = {
            TECHNICAL_TEMPLATE: [
                "# Technical reference: {{PROJECT_NAME}}",
                "## Requirements and compatibility",
                "## Usage reference",
                "## Configuration",
                "## Data and storage",
                "## Security and privacy",
                "## Updates and recovery",
                "## Limits and troubleshooting",
            ],
            DEVELOPMENT_TEMPLATE: [
                "# Development guide: {{PROJECT_NAME}}",
                "## Local development",
                "## Source layout",
                "## Architecture and control flow",
                "## Interfaces and contracts",
                "## State and failure handling",
                "## Security implementation",
                "## Validation",
                "## Maintenance and migrations",
                "## Packaging and releases",
            ],
        }
        for path, headings in expected_headings.items():
            with self.subTest(template=path.name):
                text = path.read_text(encoding="utf-8")
                canonical = text.split("````markdown\n", 1)[1].split("\n````", 1)[0]
                for heading in headings:
                    self.assertIn(heading, canonical)
                self.assertIn("[Back to README](README.md)", canonical)
                self.assertIn("../SKILL.md", text)
                self.assertIn("destinations exist or are approved companion files", text)
                self.assertIn("remove instructional comments", text)
                self.assertIn("repository-local rules", text)

        technical = TECHNICAL_TEMPLATE.read_text(encoding="utf-8")
        technical_body = re.sub(r"<!--[\s\S]*?-->", "", technical.split("````markdown\n", 1)[1].split("\n````", 1)[0])
        self.assertNotRegex(
            technical_body,
            r"(?mi)^##+\s+(?:Architecture.*|Source layout|Local development|Interfaces and contracts|Validation|Packaging.*|Tests?|Fixtures?|Benchmarks?)\s*$",
        )
        self.assertNotRegex(technical_body, r"npm\s+(?:test|pack|publish)|python3?\s+-m\s+unittest")
        for category in ["endpoint catalogs", "payloads", "schemas", "tool contracts", "architecture", "tests", "publication internals"]:
            self.assertIn(category, technical)
        self.assertIn("user-facing health check is allowed", technical)

        development = DEVELOPMENT_TEMPLATE.read_text(encoding="utf-8")
        self.assertIn("Contributor-only implementation, API, architecture, testing, and maintenance information.", development)
        self.assertIn("[Advanced user technical reference](TECHNICAL.md)", development)
        self.assertIn("Approval for `TECHNICAL.md` does not approve this file.", development)
        self.assertIn("omit its link", development)
        self.assertIn("Do not install, publish, deploy, migrate real data, or change settings", development)

    def test_companion_resources_are_referenced_and_readme_links_are_conditional(self):
        skill = SKILL.read_text(encoding="utf-8")
        decisions = SECTION_DECISIONS.read_text(encoding="utf-8")
        for path in [TECHNICAL_TEMPLATE, DEVELOPMENT_TEMPLATE]:
            relative = path.relative_to(SKILL_DIR).as_posix()
            self.assertIn(relative, skill)
            self.assertIn(path.name, decisions)
            self.assertTrue((SKILL_DIR / relative).is_file())
        readme_template = TEMPLATE.read_text(encoding="utf-8")
        self.assertIn("Follow the consent step in ../SKILL.md", readme_template)
        self.assertIn("Omit each missing or declined destination", readme_template)
        self.assertIn("(TECHNICAL.md)", readme_template)
        self.assertIn("(DEVELOPMENT.md)", readme_template)

    def test_bundled_resources_and_package_metadata(self):
        expected_paths = [
            SKILL,
            TEMPLATE,
            TECHNICAL_TEMPLATE,
            DEVELOPMENT_TEMPLATE,
            SECTION_DECISIONS,
            ROUTING,
            README,
            TECHNICAL,
            DEVELOPMENT,
            PACKAGE_JSON,
            LICENSE,
            Path(__file__),
        ]
        for path in expected_paths:
            self.assertTrue(path.is_file(), f"missing {path.relative_to(PACKAGE_ROOT)}")

        package = json.loads(PACKAGE_JSON.read_text(encoding="utf-8"))
        self.assertEqual(package["name"], PACKAGE_NAME)
        self.assertEqual(package["license"], "MIT")
        self.assertIn("pi-package", package["keywords"])
        self.assertIn("skill", package["keywords"])
        self.assertEqual(package["pi"], {"skills": ["./skills"]})
        self.assertEqual([entry for entry in package["files"] if not entry.startswith("!")], EXPECTED_FILES)
        self.assertNotIn("dependencies", package)
        self.assertRegex(package["scripts"]["test"], r"python3.*unittest.*skills/project-readme/tests")
        # npm's default Windows shell treats single quotes as literal pattern characters.
        self.assertIn('-p "test_*.py"', package["scripts"]["test"])

    def test_template_and_section_catalog_cover_approved_profiles(self):
        template = TEMPLATE.read_text(encoding="utf-8")
        decisions = SECTION_DECISIONS.read_text(encoding="utf-8")
        combined = (template + "\n" + decisions).lower()
        for phrase in [
            "user-oriented",
            "developer/library-oriented",
            "main window",
            "what you can do",
            "quick start",
            "safety and privacy",
            "troubleshooting",
            "contributing and support",
            "license",
            "conditional",
        ]:
            self.assertIn(phrase, combined)
        for developer_section in ["minimal working", "public api", "supported runtime", "verification"]:
            self.assertIn(developer_section, combined)
        self.assertIn("include", decisions.lower())
        self.assertIn("omit", decisions.lower())
        self.assertTrue("relocate" in decisions.lower() or "move" in decisions.lower())

    def test_project_length_guidance_agrees_across_documents(self):
        for path in [SKILL, TEMPLATE, TECHNICAL]:
            with self.subTest(document=path.name):
                text = path.read_text(encoding="utf-8")
                self.assertIn("870 words", text)
                self.assertNotRegex(text, r"200[-–]400 words")

    def test_default_outline_reaches_first_use_before_optional_detail(self):
        template = TEMPLATE.read_text(encoding="utf-8")
        outline = template.split("````markdown\n", 1)[1].split("\n````", 1)[0]
        self.assertEqual(re.findall(r"^# (.+)$", outline, re.M), ["{{PROJECT_NAME}}"])
        self.assertEqual(
            re.findall(r"^## (.+)$", outline, re.M),
            ["Community", "Supported platforms", "Quick start", "General usage", "What you can do", "Next steps", "License"],
        )
        opening, rest = outline.split("## Quick start", 1)
        start, after_start = rest.split("## General usage", 1)
        usage = after_start.split("## What you can do", 1)[0]
        self.assertNotIn("![", rest, "Workflow screenshots belong in the separate visual guide")
        sequence = [
            "Before you start", "{{PRIMARY_INSTALL_COMMAND}}", "{{PRIMARY_RUN_COMMAND}}",
            "{{ALTERNATIVE_LAUNCH_COMMAND}}",
            "{{FIRST_TASK}}", "{{EXPECTED_RESULT}}", "{{FOLLOW_UP_ACTION}}", "{{VISIBLE_CHANGE}}", "{{STOP_OR_RESET}}",
        ]
        positions = [start.index(item) for item in sequence]
        self.assertEqual(positions, sorted(positions))
        self.assertIn("**[Quick start](#quick-start)**", opening)
        self.assertIn("```bash\n{{PRIMARY_INSTALL_COMMAND}}\n{{PRIMARY_RUN_COMMAND}}\n```", start)
        self.assertIn("```bash\n{{ALTERNATIVE_LAUNCH_COMMAND}}\n```", start)
        self.assertIn("{{COMMON_TASK}}", usage)
        self.assertIn("{{ACTION}}", usage)
        self.assertIn("{{RESULT}}", usage)
        self.assertRegex(opening, r"(?mi)^> .*status.*omit if none")
        before_license, license_section = outline.split("## License", 1)
        self.assertNotIn("{{VERIFIED_LICENSE}}", before_license)
        self.assertIn("[{{VERIFIED_LICENSE}}]({{LICENSE_PATH}})", license_section)

    def test_project_opening_and_usage_adapt_to_available_evidence(self):
        template = TEMPLATE.read_text(encoding="utf-8")
        opening = template.split("````markdown\n", 1)[1].split("## Quick start", 1)[0]
        for marker in ["LOGO_PATH", "BADGE_URL", "BADGE_TARGET", "ISSUE_URL", "DISCUSSION_URL", "SUPPORTED_ENVIRONMENT"]:
            self.assertIn("{{" + marker + "}}", opening)
        self.assertLess(opening.index("**[Quick start]"), opening.index("## Community"))
        self.assertNotIn("https://", opening, "Do not copy a reference project's links")
        for path in [SKILL, TEMPLATE, SECTION_DECISIONS, TECHNICAL]:
            with self.subTest(document=path.name):
                guidance = path.read_text(encoding="utf-8").lower()
                for term in ["logo", "badges", "community", "supported platforms", "general usage", "standalone"]:
                    self.assertIn(term, guidance)

    def test_readme_design_guidance_is_self_contained(self):
        for path in [SKILL, TEMPLATE, SECTION_DECISIONS]:
            with self.subTest(document=path.name):
                text = path.read_text(encoding="utf-8").lower()
                self.assertNotIn("frontend-design", text)
                self.assertIn("workflow diagram", text)
        references = re.findall(r"`(references/[^`]+\.md)`", SKILL.read_text(encoding="utf-8"))
        self.assertIn("references/PROJECT-README-TEMPLATE.md", references)
        for reference in references:
            target = (SKILL_DIR / reference).resolve()
            self.assertTrue(target.is_relative_to(SKILL_DIR) and target.is_file(), reference)
            self.assertIn(target.relative_to(PACKAGE_ROOT).as_posix(), EXPECTED_FILES)

    def test_template_visual_contract_and_markdown_structure(self):
        template = TEMPLATE.read_text(encoding="utf-8")
        lower = template.lower()
        for phrase in [
            "main window",
            "two to four",
            "ask the user",
            "path",
            "capture",
            "explicit opt-out",
            "descriptive alt text",
            "non-visual",
        ]:
            self.assertIn(phrase, lower)
        for path in [TEMPLATE, TECHNICAL_TEMPLATE, DEVELOPMENT_TEMPLATE]:
            with self.subTest(template=path.name):
                text = path.read_text(encoding="utf-8")
                self.assertEqual(text.count("<!--"), text.count("-->"), "unbalanced instructional comments")
                without_comments = re.sub(r"<!--[\s\S]*?-->", "", text)
                fence_counts = {}
                for match in re.finditer(r"(?m)^(`{3,}|~{3,})", without_comments):
                    marker = match.group(1)
                    fence_counts[marker] = fence_counts.get(marker, 0) + 1
                for marker, count in fence_counts.items():
                    self.assertEqual(count % 2, 0, f"unbalanced Markdown fence {marker!r}")
                self.assertNotRegex(without_comments, r"(?m)^#{1,6}\s*$", "empty Markdown heading")

    def test_user_documents_obey_repository_layers(self):
        readme = README.read_text(encoding="utf-8")
        technical = TECHNICAL.read_text(encoding="utf-8")
        development = DEVELOPMENT.read_text(encoding="utf-8")

        for heading in [
            "## Helpful when",
            "## What to share with Pi",
            "## Try asking",
            "## What you’ll get",
            "## Keep in mind",
            "## Install",
            "## Technical details",
        ]:
            self.assertIn(heading, readme)
        self.assertIn(f"pi install npm:{PACKAGE_NAME}", readme)
        # The advanced user guide ships alongside the README.
        self.assertIn("[TECHNICAL.md](TECHNICAL.md)", readme)
        self.assertNotRegex(readme, r"(?mi)^##+\s+(?:Architecture|Technology|Project structure|Development|Testing|Publishing)\s*$")
        self.assertNotIn("npm test", readme)

        for forbidden in [
            r"(?mi)^##+\s+(?:Architecture|Source layout|Development setup|Tests?|Fixtures?|Benchmarks?|Publishing)\s*$",
            r"python3\s+-B\s+-m\s+unittest",
            r"npm\s+pack\s+--dry-run",
        ]:
            self.assertIsNone(re.search(forbidden, technical), f"developer-only detail in TECHNICAL.md: {forbidden}")
        self.assertIn("(DEVELOPMENT.md)", technical)

        self.assertRegex(development, r"^# Development guide:")
        self.assertIn("[Back to README](README.md)", development)
        self.assertIn("[Advanced user technical reference](TECHNICAL.md)", development)
        self.assertTrue("test" in development.lower() or "verification" in development.lower())

    def test_lifecycle_is_explicit_and_disabled_by_default(self):
        readme = README.read_text(encoding="utf-8").lower()
        skill = SKILL.read_text(encoding="utf-8").lower()
        for phrase in ["not installed", "not enabled", "explicit authorization"]:
            self.assertIn(phrase, readme)
        self.assertIn("no runtime package", readme)
        self.assertIn("does not authorize installing, publishing", skill)

    def test_routing_fixture_has_positive_negative_and_reviewed_ambiguous_cases(self):
        fixture = json.loads(ROUTING.read_text(encoding="utf-8"))
        self.assertEqual(fixture["skill"], "project-readme")
        self.assertEqual(fixture["skill"], SKILL_DIR.name)
        self.assertGreaterEqual(len(fixture["should_trigger"]), 4)
        self.assertGreaterEqual(len(fixture["should_not_trigger"]), 6)
        self.assertGreaterEqual(len(fixture["ambiguous"]), 2)
        self.assertFalse(set(fixture["should_trigger"]) & set(fixture["should_not_trigger"]))

        positives = " ".join(fixture["should_trigger"]).lower()
        for operation in ["create", "update", "review", "harmonize"]:
            self.assertIn(operation, positives)
        negatives = " ".join(fixture["should_not_trigger"]).lower()
        for boundary in ["endpoint reference", "implement", "release notes", "contributing.md", "publish"]:
            self.assertIn(boundary, negatives)

        for case in fixture["ambiguous"]:
            for key in ["prompt", "decision", "reason"]:
                self.assertTrue(case[key].strip())
            self.assertGreaterEqual(len(case["candidate_skills"]), 2)
            self.assertIn("project-readme", case["candidate_skills"])
            self.assertEqual(case["review_status"], "reviewed")

    def test_routing_supports_companions_only_with_a_readme_task(self):
        fixture = json.loads(ROUTING.read_text(encoding="utf-8"))
        positives = " ".join(fixture["should_trigger"]).lower()
        negatives = " ".join(fixture["should_not_trigger"]).lower()
        self.assertIn("ask separately", positives)
        self.assertIn("technical.md", positives)
        self.assertIn("development.md", positives)
        self.assertIn("standalone technical.md", negatives)
        self.assertIn("standalone development.md", negatives)

    def test_package_has_no_private_paths_secrets_demo_passwords_or_model_ids(self):
        suffixes = {".md", ".json", ".py"}
        for path in PACKAGE_ROOT.rglob("*"):
            if path.is_file() and path.suffix in suffixes:
                text = path.read_text(encoding="utf-8")
                relative = path.relative_to(PACKAGE_ROOT)
                self.assertIsNone(PRIVATE_PATH.search(text), f"private path in {relative}")
                self.assertIsNone(SECRET.search(text), f"secret-like value in {relative}")
                self.assertIsNone(MODEL_ID.search(text), f"volatile model id in {relative}")
                self.assertNotRegex(text, r"(?i)demo password\s*[:=]", f"demo password in {relative}")

    def test_source_repository_catalog_uses_exact_package_name_when_available(self):
        root_readme = REPO_ROOT / "README.md"
        if not (REPO_ROOT / "AGENTS.md").is_file() or not root_readme.is_file():
            self.skipTest("installed package is not inside the source repository")
        text = root_readme.read_text(encoding="utf-8")
        self.assertIn("pi-skill-project-readme/README.md", text)
        self.assertRegex(text, r"(?is)### Skills.*Project README.*pi-skill-project-readme/README\.md")


if __name__ == "__main__":
    unittest.main()
