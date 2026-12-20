"""Prepare verified Forge downloads and publish reviewed release batches."""
import argparse
import base64
import hashlib
import http.client
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tarfile
import zipfile

REPO = 'Firstp1ck/pi-coding-agent-forge'
SKILLS = '@firstpick/agent-skills'
VERSION = r'\d+\.\d+\.\d+'
BATCH = r'dev/releases/(\d{4}\.\d{2}\.\d{2}\.[1-9]\d*)\.json'
INSTALL = """# Firstpick Agent Skills

Extract this archive outside your project. Review the SKILL.md file and
scripts in the skill you want. Skills use your agent's permissions.
Some need Python, Node.js, network access or separate credentials.

Copy one complete folder, for example skills/architecture-review, into
.agents/skills/ for Codex or Antigravity, or .claude/skills/ for Claude Code.
Keep its LICENSE and helper files together. Check for existing copies first.
Restart your agent and ask it to use architecture-review on a design decision.

To update, compare your edits before replacing the whole folder.
To uninstall, remove only the copy you added. See TECHNICAL.md for requirements.
"""


def require(condition, message):
    if not condition:
        raise ValueError(message)


def download(host, path, *, method='GET', body=None, headers=None, missing=False, limit=16 << 20):
    connection = http.client.HTTPSConnection(host, timeout=30)
    try:
        connection.request(method, path, body=body, headers=headers or {})
        response = connection.getresponse()
        if response.status == 404 and missing:
            return None
        require(200 <= response.status < 300, f'{method} {host}{path} returned {response.status}')
        data = response.read(limit + 1)
        require(len(data) <= limit, f'Response too large for {path}')
        return data
    finally:
        connection.close()


def skills_assets(data, version):
    files = {'README.md': INSTALL.encode()}
    total = 0
    with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as tar:
        for item in tar:
            path = item.name
            require(item.isfile() and path.startswith('package/') and '\\' not in path
                    and not {'', '.', '..'}.intersection(path.split('/')), f'Unsafe entry {path}')
            total += item.size
            require(total <= 64 << 20, 'Skills package too large')
            name = path.removeprefix('package/')
            if name.startswith('dist/skills/') or name == 'dist/catalog.json':
                name = name.removeprefix('dist/')
            elif name not in ('LICENSE', 'TECHNICAL.md', 'package.json'):
                continue
            require(name not in files, f'Duplicate file {name}')
            files[name] = tar.extractfile(item).read()

    pkg = json.loads(files.pop('package.json'))
    require((pkg['name'], pkg['version']) == (SKILLS, version), 'Wrong skills package')
    catalog = json.loads(files['catalog.json'])
    skills = {name for group in catalog.values() for name in group}
    require(skills and {'LICENSE', 'TECHNICAL.md'} <= files.keys(), 'Incomplete skills archive')
    for name in skills:
        for required in ('SKILL.md', 'LICENSE'):
            require(f'skills/{name}/{required}' in files, f'Missing {name}/{required}')
    require({key.split('/')[1] for key in files if key.startswith('skills/')} == skills,
            'Unexpected skills in archive')
    stem = 'firstpick-agent-skills-' + version
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w') as archive:
        for name, content in sorted(files.items()):
            info = zipfile.ZipInfo(stem + '/' + name)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, content, compress_type=zipfile.ZIP_DEFLATED)
    filename = stem + '.zip'
    data = buffer.getvalue()
    checksum = hashlib.sha256(data).hexdigest()
    return {filename: data, filename + '.sha256': f'{checksum}  {filename}\n'.encode()}


def verify_package(pkg):
    name, version = pkg['name'], pkg['version']
    registry = 'registry.npmjs.org'
    manifest = json.loads(download(registry, '/' + name.replace('/', '%2f') + '/' + version))
    require((manifest['name'], manifest['version']) == (name, version)
            and manifest['dist']['integrity'] == pkg['integrity'], f'npm mismatch for {name}@{version}')
    if name != SKILLS:
        return {}
    path = f'/{SKILLS}/-/agent-skills-{version}.tgz'
    data = download(registry, path)
    digest = base64.b64encode(hashlib.sha512(data).digest()).decode()
    require('sha512-' + digest == pkg['integrity'], 'Skills tarball integrity mismatch')
    return skills_assets(data, version)


def git(*args):
    return subprocess.check_output(['git', *args], text=True, timeout=60).strip()


def prepare(batch, sha, tag):
    sections = {'Breaking changes': [], "What's new": [], 'Bug fixes': []}
    for line in batch['changes']:
        require(isinstance(line, str) and line.strip() and '\n' not in line, 'Invalid change')
        kind, _, text = line.partition(': ')
        heading = 'Breaking changes' if kind.endswith('!') or kind == 'BREAKING CHANGE' else (
            'Bug fixes' if re.fullmatch(r'fix(\([^)]+\))?', kind) else "What's new")
        sections[heading].append('- ' + (text if kind in ('feat', 'fix', 'perf') else line))
    lines = []
    for title, items in sections.items():
        if items:
            lines.extend(['## ' + title, '', *items, ''])
    lines.extend(['## Updated packages', '', '| Package | Previous | Published |', '| --- | --- | --- |'])
    assets = {}
    seen = set()
    require(batch['packages'], 'Empty batch')
    for pkg in batch['packages']:
        name, version, previous, folder = (pkg[k] for k in ('name', 'version', 'previous', 'directory'))
        require(re.fullmatch(r'@firstpick/[a-z0-9-]+', name) and name not in seen
                and re.fullmatch(r'agent-skills|pi-[a-z0-9-]+', folder)
                and re.fullmatch(VERSION, version) and (previous is None or re.fullmatch(VERSION, previous))
                and re.fullmatch(r'sha512-[A-Za-z0-9+/]{86}==', pkg['integrity']), 'Invalid package record')
        seen.add(name)
        source = json.loads(git('show', f'{sha}:{folder}/package.json'))
        require(not source.get('private') and (source['name'], source['version']) == (name, version),
                f'Commit mismatch for {name}@{version}')
        assets.update(verify_package(pkg))
        link = f'https://www.npmjs.com/package/{name}/v/{version}'
        lines.append(f'| `{name}` | {previous or "First release"} | [{version}]({link}) |')
    if assets:
        lines.extend(['', '## Downloads', '', 'Extract the ZIP and follow README.md to install individual skills.', ''])
        for file in assets:
            lines.append(f'- [{file}](https://github.com/{REPO}/releases/download/{tag}/{file})')
    return '\n'.join(lines), assets


def github(path, method='GET', data=None, missing=False):
    upload = isinstance(data, bytes)
    headers = {'Authorization': 'Bearer ' + os.environ['GH_TOKEN'], 'User-Agent': 'forge-release',
               'Content-Type': 'application/octet-stream' if upload else 'application/json'}
    body = data if upload or data is None else json.dumps(data).encode()
    response = download('uploads.github.com' if upload else 'api.github.com', f'/repos/{REPO}/' + path,
                        method=method, body=body, headers=headers, missing=missing)
    return json.loads(response) if response else None


def find_release(tag):
    # The tag endpoint omits unpublished drafts, including interrupted uploads.
    published = github('releases/tags/' + tag, missing=True)
    if published:
        return published
    for page in range(1, 101):
        releases = github(f'releases?per_page=100&page={page}')
        for release in releases:
            if release['tag_name'] == tag:
                return release
        if len(releases) < 100:
            return None
    raise ValueError('Release history exceeded lookup limit')


def publish(tag, sha, notes, assets):
    ref = github('git/ref/tags/' + tag, missing=True)
    if ref:
        require(ref['object']['sha'] == sha, f'Conflicting tag {tag}')
    release = find_release(tag)
    title = 'Pi Coding Agent Forge ' + tag
    if release:
        require(release['target_commitish'] == sha and release['name'] == title
                and release['body'].replace('\r\n', '\n') == notes, f'Conflicting release {tag}')
    else:
        release = github('releases', 'POST', dict(tag_name=tag, target_commitish=sha,
                                                   name=title, body=notes, draft=True))
    path = 'releases/' + str(release['id'])
    expected = {name: 'sha256:' + hashlib.sha256(data).hexdigest() for name, data in assets.items()}
    existing = {}
    placeholders = []
    for asset in release['assets']:
        name = asset['name']
        # GitHub can retain an empty starter after a failed upload (HTTP 502).
        if release['draft'] and name in expected and asset['state'] == 'starter' and asset['size'] == 0:
            placeholders.append(asset['id'])
        else:
            require(asset['state'] == 'uploaded' and name in expected and asset['digest'] == expected[name],
                    f'Conflicting asset {name} for {tag}')
            existing[name] = asset['digest']
    if release['draft']:
        for asset_id in placeholders:
            github(f'releases/assets/{asset_id}', 'DELETE')
        for name in expected.keys() - existing.keys():
            github(path + '/assets?name=' + name, 'POST', assets[name])
        release = github(path)
        require({a['name']: a['digest'] for a in release['assets']} == expected, 'Incomplete draft assets')
        if not ref:
            github('git/refs', 'POST', {'ref': 'refs/tags/' + tag, 'sha': sha})
        release = github(path, 'PATCH', {'draft': False})
    require(not release['draft'] and {a['name']: a['digest'] for a in release['assets']} == expected
            and github('git/ref/tags/' + tag)['object']['sha'] == sha, f'Incomplete release {tag}')
    print(release['html_url'])


def release_push(before, head):
    require(all(re.fullmatch('[a-f0-9]{40}', rev) for rev in (before, head)), 'Invalid push range')
    paths = git('diff', '--no-renames', '--diff-filter=A', '--name-only', before, head, '--', 'dev/releases')
    batches = []
    for path in paths.splitlines():
        match = re.fullmatch(BATCH, path)
        require(match, f'Invalid release path {path}')
        sha = git('log', '--first-parent', '--diff-filter=A', '-1', '--format=%H', before + '..' + head, '--', path)
        require(sha and git('rev-parse', sha + ':' + path) == git('rev-parse', head + ':' + path),
                'Commit the final batch and versions together')
        # GITHUB_TOKEN cannot create a historical release across workflow edits.
        require(not git('diff', '--name-only', sha, head, '--', '.github/workflows'),
                'Workflow files changed after the batch commit. Put workflow edits before release batches.')
        batches.append((path, sha, match[1]))
    for path, sha, tag in batches:
        notes, assets = prepare(json.loads(git('show', sha + ':' + path)), sha, tag)
        publish(tag, sha, notes, assets)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument('--preview', type=Path)
    action.add_argument('--publish-push', action='store_true')
    args = parser.parse_args()
    if args.preview:
        match = re.fullmatch(BATCH, args.preview.as_posix())
        require(match, 'Expected dev/releases/YYYY.MM.DD.N.json')
        notes, assets = prepare(json.loads(args.preview.read_text()), 'HEAD', match[1])
        print(notes)
        for name, content in assets.items():
            with open(name, 'xb') as file:
                file.write(content)
    else:
        require(os.environ.get('GITHUB_REPOSITORY') == REPO and os.environ.get('GITHUB_REF') == 'refs/heads/main'
                and os.environ.get('GITHUB_EVENT_NAME') == 'push', 'Only Forge main pushes can publish')
        release_push(os.environ['BEFORE'], os.environ['GITHUB_SHA'])
