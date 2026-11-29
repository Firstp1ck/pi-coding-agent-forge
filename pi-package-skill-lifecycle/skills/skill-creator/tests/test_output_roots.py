"""Output guards must keep generated drafts outside host discovery, including aliases."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

LIBRARY = Path(__file__).resolve().parents[1] / 'scripts/skill_creator_lib.mjs'


class OutputRootTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.home = self.root / 'home'
        self.home.mkdir()
        self.work = self.root / 'work'
        self.work.mkdir()
        self.agent = self.home / 'agent'
        self.env = {**os.environ, 'HOME': str(self.home), 'PI_CODING_AGENT_DIR': str(self.agent)}

    def draft(self, output=None, **options):
        parameters = {'name': 'guard-fixture', 'cwd': str(self.work), 'reusability': 'confirmed', 'reusabilityEvidence': 'Three reviewed fixture runs establish reuse.', 'sourceText': '1. Inspect the fixture input before editing.\n2. Verify the reviewed output bytes.\n', **options}
        if output is not None:
            parameters['outputDir'] = str(output)
        source = f'import {{createDraft}} from {json.dumps(LIBRARY.as_uri())};\ntry {{ console.log(JSON.stringify(await createDraft({json.dumps(parameters)}))); }} catch(e) {{ console.error(e.message);process.exitCode=2; }}'
        return subprocess.run(['node', '--input-type=module', '-e', source], cwd=self.work, env=self.env, text=True, capture_output=True, timeout=15)

    def refuse(self, output, **options):
        result = self.draft(output, **options)
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        self.assertIn('Refusing to write', result.stderr)
        self.assertFalse(list(output.rglob('SKILL.md')) if output.exists() else [])

    def test_native_and_agent_dirs_are_protected(self):
        for output in [self.home/'.omp/agent/skills/draft', self.work/'.omp/skills/draft', self.work/'.agents/skills/draft', self.home/'.agent/skills/draft', self.work.parent/'.omp/skills/draft']:
            with self.subTest(output=output):
                self.refuse(output)

    def test_package_skeleton_cannot_bypass_guard(self):
        self.refuse(self.agent/'skills/package', packageSkeleton=True)

    def test_symlink_output_to_discovered_root_is_protected(self):
        discovered = self.agent/'skills'
        discovered.mkdir(parents=True)
        alias = self.work/'alias'
        alias.symlink_to(discovered, target_is_directory=True)
        self.refuse(alias/'uncreated/draft')

    def test_discovered_root_symlink_to_output_is_protected(self):
        target = self.work/'actual'
        target.mkdir()
        discovered = self.agent/'skills'
        discovered.parent.mkdir(parents=True)
        discovered.symlink_to(target, target_is_directory=True)
        self.refuse(target/'draft')

    def test_existing_skill_file_symlink_is_protected(self):
        discovered = self.agent/'skills/enabled'
        discovered.mkdir(parents=True)
        target = discovered/'SKILL.md'
        target.write_text('preserve enabled bytes\n')
        output = self.work/'draft'
        output.mkdir()
        (output/'SKILL.md').symlink_to(target)
        result = self.draft(output, overwrite=True)
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        self.assertIn('Refusing to write', result.stderr)
        self.assertEqual(target.read_text(), 'preserve enabled bytes\n')

    def test_custom_root_blocks_default_draft(self):
        result = self.draft(discoveredSkillRoots=[str(self.agent/'drafts')])
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        self.assertFalse((self.agent/'drafts').exists())

    def test_dangling_output_file_link_is_protected(self):
        target = self.agent/'skills/active/SKILL.md'
        target.parent.mkdir(parents=True)
        output = self.work/'draft'
        output.mkdir()
        (output/'SKILL.md').symlink_to(target)
        result = self.draft(output, overwrite=True)
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        self.assertIn('Refusing to write', result.stderr)
        self.assertFalse(target.exists())

    def test_dangling_discovered_root_link_is_protected(self):
        target = self.work/'uncreated-bank'
        self.agent.mkdir(parents=True)
        (self.agent/'skills').symlink_to(target, target_is_directory=True)
        self.refuse(target/'draft')
        self.assertFalse(target.exists())

    def test_relative_missing_file_beneath_aliased_parent_is_protected(self):
        target = self.agent/'skills/active-relative/SKILL.md'
        target.parent.mkdir(parents=True)
        real = self.work/'deep/actual'
        real.mkdir(parents=True)
        alias = self.work/'aliased-parent'
        alias.symlink_to('deep/actual', target_is_directory=True)
        (real/'SKILL.md').symlink_to(os.path.relpath(target, real))
        result = self.draft(alias, overwrite=True)
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        self.assertIn('Refusing to write', result.stderr)
        self.assertFalse(target.exists())
        self.assertTrue((real/'SKILL.md').is_symlink())

    def test_relative_missing_file_beneath_safe_alias_still_works(self):
        real = self.work/'deep/actual'
        real.mkdir(parents=True)
        target = self.work/'safe-target/SKILL.md'
        target.parent.mkdir()
        alias = self.work/'aliased-parent'
        alias.symlink_to('deep/actual', target_is_directory=True)
        (real/'SKILL.md').symlink_to(os.path.relpath(target, real))
        result = self.draft(alias, overwrite=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertTrue(target.is_file())
        self.assertIn('name: guard-fixture', target.read_text())

    def test_parent_after_intermediate_alias_reaches_safe_sibling(self):
        tagged = self.work/'tagged'
        tagged.mkdir()
        safe = self.work/'safe'
        (safe/'subdir').mkdir(parents=True)
        (tagged/'route').symlink_to(safe/'subdir', target_is_directory=True)
        output = self.work/'draft'
        output.mkdir()
        (output/'kernel-control').symlink_to('../tagged/route/../control.txt')
        (output/'kernel-control').write_text('ordinary synthetic control\n')
        self.assertEqual((safe/'control.txt').read_text(), 'ordinary synthetic control\n')
        self.assertEqual((output/'kernel-control').resolve(), safe/'control.txt')
        (output/'SKILL.md').symlink_to('../tagged/route/../draft-note.md')
        result = self.draft(output, overwrite=True, discoveredSkillRoots=[str(tagged)])
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual((output/'SKILL.md').resolve(), safe/'draft-note.md')
        ordinary = self.work/'ordinary-draft'
        self.assertEqual(self.draft(ordinary).returncode, 0)
        self.assertEqual((safe/'draft-note.md').read_bytes(), (ordinary/'SKILL.md').read_bytes())
        self.assertEqual(list(tagged.iterdir()), [tagged/'route'])

    def test_blank_custom_roots_do_not_block_safe_skeleton(self):
        result = self.draft(self.work/'safe-package', packageSkeleton=True, discoveredSkillRoots=['', ' ', '\t'])
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_custom_root_preserves_literal_at_prefix(self):
        self.refuse(self.work/'@literal/draft', discoveredSkillRoots=['@literal'])

    def test_missing_tail_symlink_chain_is_protected(self):
        self.agent.mkdir(parents=True)
        target = self.work/'uncreated-bank'
        alias = self.work/'bank-alias'
        alias.symlink_to(target, target_is_directory=True)
        (self.agent/'skills').symlink_to(alias, target_is_directory=True)
        self.refuse(target/'draft')

    def test_missing_fixture_dependency_fails_before_setup(self):
        fixture = LIBRARY.parent.parent/'tests/host-runtime.py'
        output = self.work/'host-output'
        result = subprocess.run(['python3', str(fixture), '--package', str(LIBRARY.parent.parent.parent.parent),
                                 '--host', 'omp', '--out', str(output), '--typebox-dir', str(self.work/'missing-typebox')],
                                cwd=self.work, env=self.env, text=True, capture_output=True, timeout=5)
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        self.assertIn('TypeBox dependency not found', result.stderr)
        self.assertFalse(output.exists())

    def test_wrong_fixture_dependency_fails_before_setup(self):
        fixture = LIBRARY.parent.parent/'tests/host-runtime.py'
        cases = [
            ('unrelated', {'name': 'ordinary-fixture'}, ''),
            ('missing-entry', {'name': 'typebox', 'exports': './missing.mjs'}, ''),
            ('wrong-api', {'name': 'typebox', 'type': 'module', 'exports': './index.mjs'}, 'export const Type = {};\n'),
        ]
        for name, manifest, entry in cases:
            with self.subTest(case=name):
                dependency = self.work/name
                dependency.mkdir()
                (dependency/'package.json').write_text(json.dumps(manifest))
                if entry:
                    (dependency/'index.mjs').write_text(entry)
                output = self.work/(name+'-output')
                env = {**self.env, 'PATH': '/usr/bin:/bin'}
                result = subprocess.run(['python3', str(fixture), '--package', str(LIBRARY.parent.parent.parent.parent),
                                         '--host', 'omp', '--out', str(output), '--typebox-dir', str(dependency)],
                                        cwd=self.work, env=env, text=True, capture_output=True, timeout=5)
                self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
                self.assertIn('TypeBox dependency', result.stderr)
                self.assertFalse(output.exists())

    def test_cyclic_discovery_link_fails_closed(self):
        self.agent.mkdir(parents=True)
        root = self.agent/'skills'
        alias = self.work/'loop'
        root.symlink_to(alias, target_is_directory=True)
        alias.symlink_to(root, target_is_directory=True)
        result = self.draft(self.work/'safe-draft')
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        self.assertFalse((self.work/'safe-draft').exists())

    def test_override_remains_explicit_and_default_sibling_stays_safe(self):
        result = self.draft(self.agent/'skills-explicit/draft')
        self.assertEqual(result.returncode, 0, result.stderr)
        result = self.draft(self.agent/'skills/approved', allowDiscoveredOutput=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        result = self.draft()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)['skillDir'], str(self.agent/'drafts/skills/guard-fixture'))

    def test_overwrite_refusal_preserves_every_generated_byte(self):
        output = self.work/'draft'
        first = self.draft(output, withTests=True, discloseReference=True)
        self.assertEqual(first.returncode, 0, first.stderr)
        before = {str(p.relative_to(output)):p.read_bytes() for p in output.rglob('*') if p.is_file()}
        second = self.draft(output, withTests=True, discloseReference=True, sourceText='Changed procedure must not replace reviewed bytes.')
        self.assertEqual(second.returncode, 2)
        self.assertIn('Refusing to overwrite', second.stderr)
        self.assertEqual(before, {str(p.relative_to(output)):p.read_bytes() for p in output.rglob('*') if p.is_file()})


if __name__ == '__main__':
    unittest.main()
