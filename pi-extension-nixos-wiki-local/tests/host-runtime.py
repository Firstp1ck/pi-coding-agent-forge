"""Private actual-host verification. Run under a resource limiter and a loopback-only net namespace."""
import argparse
import fcntl
import hashlib
import http.server
import json
import os
from pathlib import Path
import pty
import select
import shutil
import signal
import socket
import struct
import subprocess
import tarfile
import tempfile
import termios
import threading
import time

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--out', required=True, type=Path)
parser.add_argument('--host', choices=['omp', 'pi'], default='omp')
parser.add_argument('--archive', action='store_true')
parser.add_argument('--no-skills', action='store_true')
parser.add_argument('--ignored', action='store_true')
parser.add_argument('--selector', action='store_true')
parser.add_argument('--missing', action='store_true')
args = parser.parse_args()
# Fail closed before starting any provider if the namespace has an external interface.
assert sorted(name for _, name in socket.if_nameindex()) == ['lo'], 'Use a private loopback-only net namespace'
host_binary = shutil.which(args.host)
if host_binary is None:
    raise RuntimeError(f'Required fixture host is not on PATH: {args.host}')
package = Path(__file__).resolve().parents[1]
root = package.parent
out = args.out.resolve()
out.mkdir(parents=True, exist_ok=True)
scratch = Path(tempfile.mkdtemp(prefix='nixoswiki-host-'))
home, work, corpus = scratch / 'home', scratch / 'work', scratch / 'corpus'
agent = home / 'agent'
for directory in [home, work, agent]:
    directory.mkdir(parents=True, exist_ok=True)
source = work / package.name
shutil.copytree(package, source, ignore=shutil.ignore_patterns('node_modules', '*.tgz'))
shutil.copytree(root / 'pi-utils', work / 'pi-utils', ignore=shutil.ignore_patterns('node_modules'))
modules = work / 'node_modules'
(modules / '@firstpick').mkdir(parents=True)
(modules / '@firstpick/pi-utils').symlink_to(work / 'pi-utils')
pi_modules = root / 'node_modules'
for name in ['typebox', '@earendil-works', '@mariozechner', '@sinclair']:
    if (pi_modules / name).exists():
        (modules / name).symlink_to(pi_modules / name)
if args.selector:
    shutil.copytree(root / 'pi-extension-setup-skills', work / 'pi-extension-setup-skills', ignore=shutil.ignore_patterns('node_modules'))
profiles = home / 'profiles.json'
profiles.write_text(json.dumps({'resourceDefaults': {'skills': {'enabledSkills': []}}}))
env = {'HOME': str(home), 'PATH': os.environ['PATH'], 'TMPDIR': os.environ['TMPDIR'],
       'XDG_CONFIG_HOME': str(home / '.config'), 'XDG_DATA_HOME': str(home / '.local/share'),
       'XDG_CACHE_HOME': str(home / '.cache'), 'PI_CODING_AGENT_DIR': str(agent),
       'PI_WEBUI_SETTINGS_FILE': str(profiles), 'OMP_SKIP_SETUP': '1', 'PI_OFFLINE': '1',
       'PI_TELEMETRY': '0', 'AWS_EC2_METADATA_DISABLED': 'true', 'PYTHONDONTWRITEBYTECODE': '1', 'TERM': 'xterm-256color',
       'COLORTERM': 'truecolor', 'LANG': 'C.UTF-8', 'NIXOSWIKI_DOCS_PATH': str(corpus),
       'WIKI_EVENTS': str(out / 'events.jsonl'), 'GIT_CONFIG_GLOBAL': str(home / '.gitconfig'),
       'GIT_CONFIG_NOSYSTEM': '1', 'GIT_TERMINAL_PROMPT': '0', 'GIT_ALLOW_PROTOCOL': 'file'}
commands, requests, actions, frames, assertions, failures = [], [], [], [], [], []

def run(command, cwd=work, timeout=90):
    result = subprocess.run(command, cwd=cwd, env=env, capture_output=True, text=True, timeout=timeout)
    record = {'command': command, 'cwd': str(cwd), 'environment': env, 'exitCode': result.returncode,
              'stdout': result.stdout, 'stderr': result.stderr}
    commands.append(record)
    (out / 'commands.json').write_text(json.dumps(commands, indent=2) + '\n')
    if result.returncode:
        raise RuntimeError(str(record))
    return result.stdout

archive = None
if args.archive:
    packed = json.loads(run(['npm', 'pack', '--json', '--ignore-scripts'], source))
    item = packed[0] if isinstance(packed, list) else next(iter(packed.values()))
    archive = source / item['filename']
    unpacked = work / 'unpacked'
    unpacked.mkdir()
    with tarfile.open(archive) as tar:
        tar.extractall(unpacked, filter='data')
    source = unpacked / 'package'
    for file in package.rglob('*'):
        relative = file.relative_to(package)
        if file.is_file() and 'node_modules' not in relative.parts:
            assert (source / relative).read_bytes() == file.read_bytes(), str(relative)
    assertions.append('Final archive includes byte-identical entries, guides, complete skills/references and tests')

run(['bun', 'tests/mocktest.ts'], source)
run(['bun', 'tests/prompttest.ts'], source)
run(['bun', 'tests/setuptest.ts'], source)
regression = work / 'tests/pi-wiki-start-compat.test.mjs'
regression.parent.mkdir()
shutil.copyfile(root / 'tests/pi-wiki-start-compat.test.mjs', regression)
run(['node', '--experimental-strip-types', '--test', '--test-name-pattern', '^nixos-wiki-local', str(regression)])

# Each text and expected result below is a worked fixture independent of parser output.
flakes = ('---\ntitle: Flakes\n---\n# Flakes\nLocal flake guide.\n\n'
          '## Introduction\nUse nix flake inputs and outputs.\n\n'
          '## Dependency management\nPin dependency inputs with follows in flake.lock.\n\n'
          '## Update\nRun nix flake update after reviewing changes.\n\n'
          '## Checks\nRun nix flake check.\n\n'
          '## Notes\n' + 'Synthetic documentation padding for bounded reads. ' * 65 + '\n')
fixture = {
    'nix.dev/source/concepts/flakes.md': flakes,
    'nixpkgs/nixos/doc/manual/configuration/config-file.section.md': '# Configuration\n## System packages\nenvironment.systemPackages installs declarative packages in configuration.nix.\n[Packages](packages.md)\n',
    'nixpkgs/nixos/doc/manual/configuration/packages.md': '# Packages\n## Package selection\nChoose the hello package.\n',
    'nixpkgs/doc/build-helpers/fetchers.chapter.md': '# Fetchers\n## GitHub\nfetchFromGitHub uses a sha256 hash for fixed sources.\n',
    'nixpkgs/doc/build-helpers/dev-shell-tools.chapter.md': '# Development shells\n## Interactive\nnix develop opens a devShell.\n',
    'nix/doc/manual/source/package-management/garbage-collection.md': '# Garbage collection\n## Store roots\nnix store garbage collection preserves gc roots.\n',
    'nix/doc/manual/src/reference.rst': 'RST fixture\n===========\nNix rst source remains searchable.\n',
    'nix.dev/source/tutorials/example.mdx': '# MDX fixture\nNix mdx content.\n',
}
(out / 'expected-fixtures.json').write_text(json.dumps(fixture, indent=2) + '\n')
# Rewrites happen solely in the private global config; the product's URLs remain unchanged.
for repo in ['nixpkgs', 'nix.dev', 'nix']:
    remote = scratch / 'remotes' / repo
    remote.mkdir(parents=True)
    for name, body in fixture.items():
        if name.startswith(repo + '/'):
            target = remote / name[len(repo) + 1:]
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(body)
    (remote / 'non-doc-code').mkdir()
    (remote / 'non-doc-code/unused.ts').write_text('must not be checked out\n')
    binary = remote / ('source/image.png' if repo == 'nix.dev' else 'doc/image.png')
    binary.parent.mkdir(parents=True, exist_ok=True)
    binary.write_bytes(b'synthetic excluded binary')
    run(['git', 'init', '-b', 'main'], remote)
    run(['git', 'add', '.'], remote)
    run(['git', '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-m', 'Synthetic docs'], remote)
    run(['git', 'config', '--global', f'url.file://{remote}.insteadOf', f'https://github.com/NixOS/{repo}.git'])
if not args.missing:
    # Setup itself will clone the corpus through these local remotes.
    corpus.mkdir()

private_bin = scratch / 'bin'
private_bin.mkdir()
git_wrapper = private_bin / 'git'
git_wrapper.write_text('#!/bin/sh\nprintf "%s\\n" "$*" >> "$HOME/git-invocations.log"\nif [ "$1" = checkout ]; then sleep 1; fi\nexec /usr/bin/git "$@"\n')
git_wrapper.chmod(0o755)
env['PATH'] = str(private_bin) + ':' + env['PATH']

skill_path = source / 'skills/nixos-local/SKILL.md'

calls = [
    ('nixoswiki_search', {'query': 'nix flake input follows update', 'limit': 3}),
    ('nixoswiki_sections', {'page': 'Flakes', 'maxSections': 3}),
    ('nixoswiki_extract', {'page': 'Flakes', 'section': 'Dependency management', 'maxChars': 1000, 'maxSections': 1}),
    ('nixoswiki_read', {'page': 'Flakes', 'maxChars': 1000}),
    ('nixoswiki_related', {'page': 'Configuration', 'limit': 1}),
    ('nixoswiki_smoke_test', {'maxSearchResults': 5}),
    ('nixoswiki_read', {'page': 'ABSENT_FIXTURE_PAGE'}),
]

def text_content(content):
    if isinstance(content, str):
        return content
    return ''.join(p.get('text', '') for p in content if p.get('type') == 'text')

class Provider(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        messages = body['messages']
        last_user = max(i for i, m in enumerate(messages) if m['role'] == 'user')
        user = text_content(messages[last_user]['content'])
        done = sum(m['role'] == 'tool' for m in messages[last_user + 1:])
        resources = [('read', {'path': str(skill_path)})] + [('read', {'path': str(skill_path.parent / 'references' / name)}) for name in ['troubleshooting-policy.md', 'safety-rules.md', 'query-expansions.md', 'source-map.md', 'non-nixos-host-policy.md']]
        script = resources if 'RESOURCES' in user else calls if 'LOOKUP' in user else [('nixoswiki_search', {'query': 'refreshedSentinel', 'limit': 1})] if 'REFRESH' in user else []
        background = user.startswith('Compress into one routing hint')
        if background:
            script = []
        index = len(requests)
        if done < len(script):
            name, params = script[done]
            delta = {'role': 'assistant', 'tool_calls': [{'index': 0, 'id': f'call_{index}', 'type': 'function', 'function': {'name': name, 'arguments': json.dumps(params)}}]}
            finish = 'tool_calls'
        else:
            systems = '\n\n'.join(text_content(m['content']) for m in messages if m['role'] in ['system', 'developer'])
            routed = 'local documentation routing:' in systems
            delta = {'role': 'assistant', 'content': f'FIXTURE_DONE routed={routed}. ' + ('Flakes: Pin dependency inputs with follows in flake.lock. Local citation: ' + str(corpus / 'nix.dev/source/concepts/flakes.md') if script else 'Provider request received.')}
            if background:
                delta['content'] = 'NixOS local documentation lookup'
            finish = 'stop'
        requests.append({'path': self.path, 'body': body, 'user': user, 'scriptIndex': done, 'response': delta, 'background': background})
        (out / 'requests.json').write_text(json.dumps(requests, indent=2) + '\n')
        try:
            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream')
            self.end_headers()
            for part, reason in [(delta, None), ({}, finish)]:
                chunk = {'id': 'fixture', 'object': 'chat.completion.chunk', 'created': 1, 'model': 'fixture', 'choices': [{'index': 0, 'delta': part, 'finish_reason': reason}]}
                self.wfile.write(('data: ' + json.dumps(chunk) + '\n\n').encode())
            self.wfile.write(b'data: [DONE]\n\n')
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError) as error:
            failures.append(str(error))

server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Provider)
threading.Thread(target=server.serve_forever, daemon=True).start()
models = {'providers': {'fixture': {'baseUrl': f'http://127.0.0.1:{server.server_port}/v1', 'apiKey': 'synthetic-only', 'api': 'openai-completions', 'models': [{'id': 'fixture', 'name': 'Local wiki fixture', 'reasoning': False, 'input': ['text'], 'cost': {'input': 0, 'output': 0, 'cacheRead': 0, 'cacheWrite': 0}, 'contextWindow': 128000, 'maxTokens': 4096}]}}}
(agent / ('models.yml' if args.host == 'omp' else 'models.json')).write_text(json.dumps(models))
if args.host == 'omp':
    (agent / 'config.yml').write_text('disabledProviders: [ollama, llama.cpp, lm-studio, apple]\ncheckForUpdates: false\ncomposer:\n  predictions: false\n' + ('skills:\n  ignoredSkills: [nixos-local]\n' if args.ignored else ''))
else:
    (agent / 'settings.json').write_text(json.dumps({'compaction': {'enabled': False}, 'retry': {'enabled': False, 'maxRetries': 0}, 'packages': [], 'disabledProviders': ['ollama', 'llama.cpp', 'lm-studio', 'apple']}))

before = work / 'before.ts'
before.write_text('''import {appendFileSync} from "node:fs";
export default function(pi) { pi.on("before_agent_start",(event)=> {
 const original=event.systemPrompt;
 const systemPrompt=Array.isArray(original)?[...original,"STATIC_SENTINEL\\nbyte-for-byte\\n"]:original+"\\n\\nSTATIC_SENTINEL\\nbyte-for-byte\\n";
 appendFileSync(process.env.WIKI_EVENTS,JSON.stringify({event:"before",data:{...event,systemPrompt}})+"\\n");
 return {systemPrompt};
}); }
''')
observer = work / 'observer.ts'
observer.write_text(('import {getActiveSkills} from "@oh-my-pi/pi-coding-agent";\n' if args.host == 'omp' else 'const getActiveSkills=()=>[];\n') + '''import {appendFileSync,writeFileSync} from "node:fs";
export default function(pi) {
 const record=(event,data)=>appendFileSync(process.env.WIKI_EVENTS,JSON.stringify({event,data})+"\\n");
 pi.on("before_agent_start",e=>{record("after",e);});
 for(const name of ["session_start","agent_end","tool_result"]) pi.on(name,(e,ctx)=>{record(name,e);if(name==="session_start"){record("admitted_skills",getActiveSkills());ctx.ui.notify("WIKI_READY","info");}});
 pi.registerCommand("fixture-exit",{handler:(_args,ctx)=>ctx.shutdown()});
 pi.registerCommand("fixture-edit",{handler:(_args,ctx)=>{writeFileSync(process.env.NIXOSWIKI_DOCS_PATH+"/nix.dev/source/concepts/flakes.md","# Refreshed flake\\nrefreshedSentinel independently edited corpus.\\n");ctx.ui.notify("FIXTURE_EDITED","info");}});
 pi.registerCommand("fixture-scope",{handler:(args,ctx)=>{pi.appendEntry("webui-skills-config",{enabledSkills:args==="allow"?["nixos-local"]:[]});ctx.ui.notify("FIXTURE_SCOPE_SAVED","info");}});
 pi.registerCommand("fixture-custom",{handler:()=>pi.sendMessage({customType:"fixture-custom",content:"CUSTOM_SENTINEL",display:true},{triggerTurn:true})});
}
''')
if args.host == 'omp':
    run([host_binary, '--version'])
    command = [host_binary, '--offline', '--no-lsp', '--no-title', '--no-context-files', '--no-rules', '--motion', 'none']
else:
    run([host_binary, '--version'])
    command = [host_binary, '--offline', '--no-mcp', '--no-prompt-templates', '--no-themes', '--no-context-files', '--approve']
    if not args.no_skills:
        command += ['--skill', str(source / 'skills/nixos-local')]
if args.no_skills:
    command += ['--no-skills']
# Explicit before/package/after ordering keeps prompt parity independently observable.
if args.host == 'omp':
    # Linked plugin loads before explicit extensions. The before observer is linked as a separate earlier plugin.
    observer_package = work / 'aaa-before'
    observer_package.mkdir()
    shutil.copyfile(before, observer_package / 'before.ts')
    (observer_package / 'package.json').write_text(json.dumps({'name': 'aaa-before', 'version': '1.0.0', 'omp': {'extensions': ['./before.ts']}}))
    if args.selector:
        run([host_binary, 'plugin', 'link', str(work / 'pi-extension-setup-skills')])
    run([host_binary, 'plugin', 'link', str(observer_package)])
    run([host_binary, 'plugin', 'link', str(source)])
else:
    command += ['-e', str(before), '-e', str(source / 'index.ts')]
allowed_tools = 'read' if args.host == 'omp' else 'read,nixoswiki_search,nixoswiki_read,nixoswiki_sections,nixoswiki_extract,nixoswiki_related,nixoswiki_smoke_test'
command += ['--model', 'fixture/fixture', '--thinking', 'off', '--tools', allowed_tools, '-e', str(observer)]
master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 48, 140, 0, 0))
process = subprocess.Popen(command, cwd=work, env=env, stdin=slave, stdout=slave, stderr=slave, start_new_session=True)
os.close(slave)
raw = bytearray()
started = time.monotonic()

def events():
    file = out / 'events.jsonl'
    return [json.loads(line) for line in file.read_text().splitlines()] if file.exists() else []

def drain(seconds):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        ready, _, _ = select.select([master], [], [], min(.1, max(0, end - time.monotonic())))
        if ready:
            try:
                data = os.read(master, 65536)
            except OSError:
                return
            if not data:
                return
            raw.extend(data)
            if b'\x1b[6n' in data:
                os.write(master, b'\x1b[1;1R')
        elif process.poll() is not None:
            return

def wait(predicate, label, seconds=35):
    end = time.monotonic() + seconds
    while not predicate():
        if process.poll() is not None or time.monotonic() > end:
            raise RuntimeError('Timed out: ' + label)
        drain(.1)
    drain(.3)

def send(text):
    actions.append({'seconds': round(time.monotonic() - started, 3), 'input': text})
    os.write(master, ('\x15' + text + '\r').encode())
    drain(.2)

def frame(name):
    (out / (name + '.ansi')).write_bytes(raw)
    frames.append({'raw': name + '.ansi', 'png': name + '.png'})

def prompt(text, routed):
    count = len([e for e in events() if e['event'] == 'agent_end'])
    start = len(requests)
    send(text)
    wait(lambda: len([e for e in events() if e['event'] == 'agent_end']) > count, text)
    pairs = events()
    before_prompt = [e['data']['systemPrompt'] for e in pairs if e['event'] == 'before'][-1]
    after_prompt = [e['data']['systemPrompt'] for e in pairs if e['event'] == 'after'][-1]
    if args.host == 'omp':
        assert isinstance(before_prompt, list) and isinstance(after_prompt, list)
        assert after_prompt == before_prompt + ([after_prompt[-1]] if routed else [])
    else:
        assert after_prompt.startswith(before_prompt)
        assert (after_prompt != before_prompt) == routed
    assert ('local documentation routing:' in str(after_prompt)) == routed
    for request in [r for r in requests[start:] if not r['background']]:
        systems = '\n\n'.join(text_content(m['content']) for m in request['body']['messages'] if m['role'] in ['system', 'developer'])
        for block in before_prompt if isinstance(before_prompt, list) else [before_prompt]:
            assert block in systems, 'Original static block missing from provider request'
        assert ('local documentation routing:' in systems) == routed
    assert len(requests) > start, 'No actual provider request'
    assertions.append({'prompt': text, 'routed': routed, 'staticBlockParity': True, 'providerRequests': len(requests) - start})

status, error = None, None
try:
    wait(lambda: any(e['event'] == 'session_start' for e in events()), 'ready')
    if args.missing:
        send('NixOS flake setup question')
        wait(lambda: any(e['event'] == 'after' for e in events()), 'missing corpus hook')
        wait(lambda: b'Aborting' in raw, 'missing corpus refusal')
        drain(.8)
        frame('01-missing-corpus')
        assert not any(not r['background'] for r in requests), 'Missing corpus should abort the main provider request'
        assertions.append('Missing corpus persistent warning and abort before main provider request; host background hint compression distinguished')
        send('/nixoswiki-local-setup')
        wait(lambda: b'cache: rebuilt search index' in raw, 'setup recovery')
        prompt('NixOS setup recovery check', True)
        frame('02-recovered-lookup')
        assertions.append('Same-session setup recovers lookup and clears persistent missing-docs widget')
    else:
        send('/nixoswiki-local-setup')
        wait(lambda: b'checking out documentation files only' in raw, 'native setup progress')
        frame('00-setup-progress')
        wait(lambda: b'cache: rebuilt search index' in raw, 'local Git setup')
        frame('01-local-setup')
        for repo in ['nixpkgs', 'nix.dev', 'nix']:
            assert (corpus / repo / '.git').is_dir()
            assert not (corpus / repo / 'non-doc-code/unused.ts').exists()
            assert not list((corpus / repo).rglob('image.png'))
        send('/nixoswiki-status')
        wait(lambda: b'"pageCount": 8' in raw, 'status command')
        send('/nixoswiki-smoke-test')
        wait(lambda: b'search: fetchers' in raw, 'smoke command')
        frame('02-status-and-smoke')
        loaded = not (args.no_skills or args.ignored or args.selector)
        prompt('Explain JSON serialization briefly', loaded)
        frame('03-unrelated')
        prompt('LOOKUP NixOS flake documentation', True)
        frame('04-six-tools-lookup')
        results = [m for m in requests[-1]['body']['messages'] if m['role'] == 'tool'][-len(calls):]
        assert len(results) == len(calls)
        parsed = []
        for item in results:
            content = text_content(item['content'])
            try:
                parsed.append(json.loads(content))
            except json.JSONDecodeError:
                parsed.append(content)
        (out / 'actual-tool-results.json').write_text(json.dumps(parsed, indent=2) + '\n')
        search, sections, extract, read, related, smoke, absent = parsed
        assert search['results'][0]['title'] == 'Flakes' and search['results'][0]['source'] == 'nix.dev'
        assert search['results'][0]['path'] == str(corpus / 'nix.dev/source/concepts/flakes.md')
        assert len(search['results']) <= 3
        assert [s['title'] for s in sections['sections']] == ['Flakes', 'Introduction', 'Dependency management']
        assert sections['omittedSectionCount'] == 3
        assert extract['text'] == '## Dependency management\n\nPin dependency inputs with follows in flake.lock.'
        assert extract['citation'].endswith(' — Dependency management')
        assert read['truncated'] and len(read['text']) < 1100
        assert related['links'][0]['title'] == 'Packages'
        assert related['links'][0]['path'] == str(corpus / 'nixpkgs/nixos/doc/manual/configuration/packages.md')
        assert smoke['ok'], smoke
        assert absent == "No NixOS/Nix Docs page matched 'ABSENT_FIXTURE_PAGE'. Try a local wiki search first.", absent
        assertions.append('Six actual tools: independent title/source/path/section/passage/link, output bounds, smoke and absent-page checks')
        if loaded:
            if args.host == 'omp':
                catalog = [e['data'] for e in events() if e['event'] == 'admitted_skills'][-1]
                admitted = next(skill for skill in catalog if skill['name'] == 'nixos-local')
                skill_path = Path(admitted['filePath'])
            prompt('RESOURCES NixOS read the complete skill and all five references', True)
            delivered = [text_content(m['content']) for m in requests[-1]['body']['messages'] if m['role'] == 'tool'][-6:]
            expected_files = [source / 'skills/nixos-local/SKILL.md'] + sorted((source / 'skills/nixos-local/references').glob('*.md'))
            for file in expected_files:
                # Native read adds line numbering; compare every nonempty source line in order.
                body = file.read_text()
                response = next(content for content in delivered if all(line in content for line in body.splitlines() if line.strip()))
                assert response
            assertions.append({'completeSkillAndReferencesRead': True, 'nativeSkillPath': str(skill_path)})
        if args.selector:
            send('/fixture-scope allow')
            wait(lambda: b'FIXTURE_SCOPE_SAVED' in raw, 'save scope')
            prompt('Explain JSON serialization after scope selection', True)
        count = len([e for e in events() if e['event'] == 'agent_end'])
        hooks_before = len([e for e in events() if e['event'] == 'after'])
        prior_system = [m for m in requests[-1]['body']['messages'] if m['role'] in ['system', 'developer']]
        send('/fixture-custom')
        wait(lambda: len([e for e in events() if e['event'] == 'agent_end']) > count, 'custom continuation')
        if args.host == 'omp':
            assert len([e for e in events() if e['event'] == 'after']) == hooks_before
            assert [m for m in requests[-1]['body']['messages'] if m['role'] in ['system', 'developer']] == prior_system
            assertions.append('OMP custom continuation bypasses before-start and reuses previous host prompt without a new policy')
        else:
            assert len([e for e in events() if e['event'] == 'after']) == hooks_before + 1
            assert not any('local documentation routing:' in str(m['content']) for m in requests[-1]['body']['messages'] if m['role'] in ['system', 'developer'])
            assertions.append('Pi custom-message continuation hook no-op')
        send('/fixture-edit')
        wait(lambda: b'FIXTURE_EDITED' in raw, 'edit corpus')
        prompt('REFRESH NixOS refreshedSentinel', True)
        last = [m for m in requests[-1]['body']['messages'] if m['role'] == 'tool'][-1]
        refreshed = json.loads(text_content(last['content']))
        assert refreshed['results'][0]['title'] == 'Refreshed flake'
        assertions.append('Cache refresh after independently edited fixture')
        frame('05-cache-refresh')
        # Verify existing Git update branch without requiring upstream or mutating live repositories.
        send('/nixoswiki-local-setup')
        wait(lambda: b'nixpkgs: updated' in raw, 'fast-forward update')
        frame('06-update-existing')
    send('/fixture-exit')
    process.wait(timeout=12)
    status = process.returncode
    assert status == 0, status
except Exception as exc:
    error = repr(exc)
    failures.append(error)
    frame('failure')
    raise
finally:
    if process.poll() is None:
        os.killpg(process.pid, signal.SIGTERM)
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            process.wait(timeout=5)
    os.close(master)
    server.shutdown()
    (out / 'terminal.ansi').write_bytes(raw)
    source_hashes = {str(p.relative_to(package)): hashlib.sha256(p.read_bytes()).hexdigest() for p in package.rglob('*') if p.is_file() and 'node_modules' not in p.parts}
    (out / 'git-invocations.log').write_text((home / 'git-invocations.log').read_text() if (home / 'git-invocations.log').exists() else '')
    provenance = {'package': package.name, 'version': json.loads((package / 'package.json').read_text())['version'], 'host': args.host,
                  'command': command, 'cwd': str(work), 'environment': env, 'source': str(source), 'scratch': str(scratch),
                  'sourceSha256': source_hashes, 'archive': str(archive) if archive else None,
                  'archiveSha256': hashlib.sha256(archive.read_bytes()).hexdigest() if archive else None,
                  'exitCode': status, 'processExitCode': process.returncode, 'error': error, 'failures': failures,
                  'columns': 140, 'rows': 48, 'frames': frames, 'actions': actions, 'assertions': assertions,
                  'boundary': 'Synthetic corpora, private local Git remotes, loopback-only network namespace; actual Pi/OMP process and provider tool dispatch'}
    (out / 'provenance.json').write_text(json.dumps(provenance, indent=2) + '\n')
print(json.dumps({'ok': True, 'out': str(out), 'assertions': len(assertions), 'requests': len(requests)}))
