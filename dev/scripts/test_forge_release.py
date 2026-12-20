import base64
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import forge_release as forge


def package(extra=None):
    files = {'dist/catalog.json': b'{"pi-skill-a":["a"]}', 'LICENSE': b'MIT',
             'TECHNICAL.md': b'guide', 'dist/skills/a/LICENSE': b'MIT',
             'dist/skills/a/SKILL.md': b'Run helper.py', 'dist/skills/a/helper.py': b'print(1)',
             'list.mjs': b'CLI', 'package.json': b'{"name":"@firstpick/agent-skills","version":"1.0.1"}'}
    data = io.BytesIO()
    with tarfile.open(fileobj=data, mode='w:gz') as archive:
        for name, content in {**files, **(extra or {})}.items():
            entry = tarfile.TarInfo('package/' + name)
            entry.size = len(content)
            archive.addfile(entry, io.BytesIO(content))
    return data.getvalue()


class ForgeTest(unittest.TestCase):
    def test_archive(self):
        data = package()
        assets = forge.skills_assets(data, '1.0.1')
        self.assertEqual(assets, forge.skills_assets(data, '1.0.1'))
        stem = 'firstpick-agent-skills-1.0.1'
        payload = assets[stem + '.zip']
        self.assertEqual(assets[stem + '.zip.sha256'].decode(),
                         hashlib.sha256(payload).hexdigest() + '  ' + stem + '.zip\n')
        with zipfile.ZipFile(io.BytesIO(payload)) as archive:
            self.assertEqual(archive.read(stem + '/skills/a/helper.py'), b'print(1)')
            self.assertIn(b'permissions', archive.read(stem + '/README.md'))
            self.assertNotIn(stem + '/list.mjs', archive.namelist())
            self.assertIsNone(archive.testzip())
        with self.assertRaisesRegex(ValueError, 'Unsafe'):
            forge.skills_assets(package({'dist/skills/a/../escape': b''}), '1.0.1')
        with self.assertRaisesRegex(ValueError, 'Missing'):
            forge.skills_assets(package({'dist/catalog.json': b'{"pkg":["missing"]}'}), '1.0.1')

    def test_batch(self):
        with tempfile.TemporaryDirectory() as temp:
            cwd = Path.cwd()
            try:
                os.chdir(temp)
                self.run_batch()
            finally:
                os.chdir(cwd)

    def run_batch(self):
        forge.git('init', '-q')
        def commit(message):
            forge.git('add', '.')
            forge.git('-c', 'user.email=test@example.com', '-c', 'user.name=Test',
                      'commit', '-qm', message)
            return forge.git('rev-parse', 'HEAD')

        folder = Path('agent-skills')
        folder.mkdir()
        manifest = folder / 'package.json'
        manifest.write_text(json.dumps(dict(name=forge.SKILLS, version='1.0.0')))
        base = commit('chore: initial version')
        (folder / 'help.md').write_text('Instructions')
        commit('fix(skills): include the guide')
        manifest.write_text(json.dumps(dict(name=forge.SKILLS, version='1.0.1')))
        commit('feat: add setup\n\nBREAKING CHANGE: move the old directory')
        tarball = package()
        digest = 'sha512-' + base64.b64encode(hashlib.sha512(tarball).digest()).decode()
        record = dict(directory=str(folder.absolute()), name=forge.SKILLS, status='published',
                      version='1.0.1', oldVersion='1.0.0', published=True, publicNpmIntegrity=digest,
                      logPath='/private', detail='private hook output')
        records = [record, dict(record, status='processing'), dict(record, publicNpmIntegrity=None),
                   dict(record, status='failed'), dict(record, status='skipped')]
        wrapper = Path(__file__).resolve().with_name('forge-release.mjs').as_uri()
        with tempfile.TemporaryDirectory() as logs:
            def batch(mode):
                report = dict(root=os.getcwd(), logDir=logs, mode=mode, finishedAt='2026-12-20T12:00:00Z',
                              records=records, warnings=[])
                script = f'import {{recordBatch}} from "{wrapper}"; const result = {json.dumps(dict(report=report))};' \
                         'await recordBatch(result); console.log(JSON.stringify(result.report))'
                return json.loads(subprocess.check_output(['node', '--input-type=module', '-e', script], timeout=15))

            recovered = batch('plan')
            self.assertTrue(Path(recovered['forgeBackup']).exists())
            self.assertFalse(Path('dev/releases').exists())
            Path(recovered['forgeBackup']).unlink()
            result = batch('publish')
            self.assertEqual(result['forgeBatch'], 'dev/releases/2026.12.20.1.json')
            contents = Path(result['forgeBatch']).read_text()
            self.assertNotIn('private', contents)
            self.assertEqual(len(json.loads(contents)['packages']), 1)
            Path(result['forgeBackup']).unlink()
            self.assertNotIn('forgeBatch', batch('publish'))

        sha = commit('chore: published versions')
        Path('unrelated').touch()
        head = commit('fix: unrelated')
        npm = json.dumps(dict(name=forge.SKILLS, version='1.0.1', dist=dict(integrity=digest))).encode()
        with patch.object(forge, 'download', side_effect=[npm, b'bad']), patch.object(forge, 'github') as api:
            with self.assertRaisesRegex(ValueError, 'integrity mismatch'):
                forge.release_push(base, head)
            api.assert_not_called()

        def registry(host, path):
            self.assertEqual(host, 'registry.npmjs.org')
            return tarball if path.endswith('.tgz') else npm

        workflows = Path('.github/workflows')
        workflows.mkdir(parents=True)
        (workflows / 'test.yml').touch()
        changed = commit('ci: change workflows')
        with patch.object(forge, 'download') as network:
            with self.assertRaisesRegex(ValueError, 'Workflow files changed'):
                forge.release_push(base, changed)
            network.assert_not_called()

        release = {}
        refs = {}
        uploads = []
        interrupted = False
        def github(path, method='GET', data=None, missing=False):
            nonlocal interrupted
            if path.startswith('git/ref/'):
                return refs.get('tag')
            if path.startswith('releases/tags/'):
                return release if release and not release['draft'] else None
            if path.startswith('releases?'):
                return [release] if release else []
            if path == 'releases':
                self.assertFalse(release)
                release.update(data, id=1, assets=[], html_url='https://example.com/1')
            elif path.startswith('releases/1/assets?'):
                name = path.split('=')[1]
                if uploads and not interrupted:
                    interrupted = True
                    release['assets'].append(dict(name=name, id=42, state='starter', size=0))
                    raise TimeoutError()
                uploads.append(name)
                release['assets'].append(dict(name=name, state='uploaded', digest='sha256:' + hashlib.sha256(data).hexdigest()))
            elif path == 'releases/assets/42' and method == 'DELETE':
                self.assertTrue(release['draft'])
                self.assertEqual(release['assets'].pop()['state'], 'starter')
            elif path == 'git/refs':
                refs['tag'] = {'object': {'sha': data['sha']}}
            elif path == 'releases/1' and method == 'PATCH':
                release.update(data)
            else:
                self.assertEqual((path, method), ('releases/1', 'GET'))
            return release

        with patch.object(forge, 'download', registry), patch.object(forge, 'github', github):
            with self.assertRaises(TimeoutError):
                forge.release_push(base, head)
            self.assertTrue(release['draft'])
            forge.release_push(base, head)
            forge.release_push(base, head)
            self.assertFalse(release['draft'])
            self.assertEqual(len(uploads), 2)
            self.assertEqual(release['target_commitish'], sha)
            self.assertEqual(release['tag_name'], '2026.12.20.1')
            self.assertIn("## What's new", release['body'])
            self.assertIn('## Breaking changes', release['body'])
            self.assertIn('move the old directory', release['body'])
            self.assertIn('## Bug fixes', release['body'])
            self.assertIn('include the guide', release['body'])
            self.assertIn('1.0.0 | [1.0.1]', release['body'])
            self.assertNotIn('unrelated', release['body'])
            refs['tag']['object']['sha'] = head
            with self.assertRaisesRegex(ValueError, 'Conflicting tag'):
                forge.release_push(base, head)


if __name__ == '__main__':
    unittest.main()
