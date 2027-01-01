import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync,
  symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { writeCorpus } from '../pi-extension-quickshell-wiki-local/tests/corpus.mjs';
import { catalogFromSources, corpora, tracked } from './catalog.mjs';

const catalog = catalogFromSources();

const root = import.meta.dirname;
const expected = Object.values(catalog).flat().sort();
const read = path => readFileSync(path, 'utf8');
const cli = join(root, 'node_modules/skills/bin/cli.mjs');
const agents = ['-a', 'codex', 'claude-code', 'antigravity', 'github-copilot', 'cursor', 'opencode', 'cline', 'kiro-cli', 'qwen-code'];
const source = '@firstpick/agent-skills';

const docsHelper = join(root, 'scripts/local-docs.py');
const python = execFileSync('python3', ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' }).trim();

function put(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  return path;
}

function docsHome(t) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'local docs ')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return home;
}

function lookup(home, args, { env = {}, helper = docsHelper } = {}) {
  const result = spawnSync(python, ['-B', helper, ...args], {
    cwd: home, env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home, ...env }, encoding: 'utf8', timeout: 30000,
  });
  assert.equal(result.stderr, '');
  assert.ok(Buffer.byteLength(result.stdout) <= 16 * 1024, 'output limit');
  const output = JSON.parse(result.stdout);
  assert.equal(result.status === 0, output.ok);
  return { ...output, exit: result.status };
}

function docsError(home, args, code, options) {
  const output = lookup(home, args, options);
  assert.equal(output.error?.code, code, JSON.stringify(output));
  assert.equal(output.exit, code === 'usage' ? 2 : 1);
  assert.ok(!('results' in output));
  return output.error.message;
}

function listing(folder) {
  return readdirSync(folder, { recursive: true }).sort().map(name => {
    const info = lstatSync(join(folder, name));
    return [name, info.mode, info.mtimeMs, info.size];
  });
}

function ordinaryDocs(home) {
  put(join(home, 'arch/Pacman/Package_signing.html'), `<html><head><title>pacman/Package signing - ArchWiki</title>
<link rel="license" href="https://www.gnu.org/copyleft/fdl.html"></head><body><nav>Cobalt trust menu</nav>
<main><h1>pacman/Package signing</h1>
<h2 id="Troubleshooting">Troubleshooting</h2>
<h3 id="Cobalt_trust">Cobalt <i>trust</i></h3>
<p>Update the <code>keyring</code> &amp; clock before retrying.</p>
<pre>first
pacman-key --cobalt
</pre></main><script>Cobalt trust script</script>
<footer>This page was last edited on 3 March 2026, at 10:00.</footer></body></html>`);
  put(join(home, '.hyprwiki/content/configuring/rules.md'), `---
title: Window Rules
---

## Static effects

Cobalt float applies when the window opens.

~~~lua
# Not a heading
hl.window_rule({ cobalt = true })
~~~
`);
  put(join(home, '.nixoswiki/nix.dev/source/flakes.md'), '# Flakes\n\n## Cobalt inputs {#sec-inputs}\n\nPin cobalt inputs.\n');
  put(join(home, '.nixoswiki/nixpkgs/doc/other.rst'), 'Cobalt section\n==============\n\nReST text.\n');
  put(join(home, '.raspberrypiwiki/documentation/asciidoc/computers.adoc'),
    '= Computers\n\nBOOT_COBALT overview\n\ninclude::computers/boot.adoc[]\n');
  put(join(home, '.raspberrypiwiki/documentation/asciidoc/computers/boot.adoc'), `== Bootloader

[[BOOT_COBALT]]
=== BOOT_COBALT

----
=== Not a heading
BOOT_COBALT=0xf41
----
`);
}

function snapshot(home) {
  const folder = join(home, '.quickshell-docs.offline/snapshots', 'a'.repeat(32));
  const edit = (file, change) => {
    const data = JSON.parse(read(join(folder, file)));
    change(data);
    writeFileSync(join(folder, file), JSON.stringify(data));
  };
  return {
    folder,
    manifest: change => edit('manifest.json', change),
    // Keeps the digest and display copies consistent, so that only the check under test can fail.
    pages(change) {
      edit('pages.json', change);
      const raw = read(join(folder, 'pages.json'));
      for (const page of JSON.parse(raw)) {
        writeFileSync(join(folder, page.file), `# ${page.title}\n\nSource: ${page.sourceUrl}\nVersion: ${page.version}\n\n${page.text}\n`);
      }
      edit('manifest.json', data => { data.sha256 = createHash('sha256').update(raw).digest('hex'); });
    },
  };
}

function checkLinks(folder) {
  for (const file of readdirSync(folder, { recursive: true })) {
    assert.doesNotMatch(file, /(^|[/\\])(\.env|node_modules|__pycache__|tests|vendor)([./\\]|$)/);
    if (!file.endsWith('.md') || file.endsWith('-TEMPLATE.md')) continue;
    const path = join(folder, file);
    for (const [, link] of read(path).matchAll(/\]\(([^()#]+)(?:#[^()]*)?\)/g)) {
      if (/^(https?:|\/)/.test(link)) continue;
      const target = resolve(dirname(path), link);
      assert.ok(target.startsWith(folder + sep) && existsSync(target), path + ' → ' + link);
    }
  }
}

test('catalog accounts for the source skills without vendor and template duplicates', () => {
  const excluded = new Set(['docx-editor', 'workbook-editor']);
  assert.equal(new Set(expected).size, expected.length);
  const repo = dirname(root);
  for (const file of tracked) {
    const [pkg, folder, name, entry, ...rest] = file.split('/');
    if (folder !== 'skills' || entry !== 'SKILL.md' || rest.length) continue;
    const manifest = JSON.parse(read(join(repo, pkg, 'package.json')));
    const deprecated = /^description:\s*["']?Deprecated\b/m.test(read(join(repo, file)));
    const eligible = !manifest.private && !deprecated && !excluded.has(name);
    assert.equal(catalog[pkg]?.includes(name) ?? false, eligible, file);
  }
});

test('local-docs finds headings and passages in the four ordinary formats without changing them', t => {
  const home = docsHome(t);
  ordinaryDocs(home);
  const before = listing(home);
  const arch = term => lookup(home, ['--topic', 'arch', '--root', join(home, 'arch'), term]);

  const trust = arch('cobalt TRUST').results[0];
  assert.equal(trust.path, join(home, 'arch/Pacman/Package_signing.html'));
  assert.equal(trust.title, 'pacman/Package signing');
  assert.equal(trust.lastEdited, '3 March 2026');
  assert.equal(trust.license, 'https://www.gnu.org/copyleft/fdl.html');
  // Navigation and scripts also contain the term. Only the article counts.
  assert.equal(trust.matchCount, 1);
  assert.deepEqual(trust.matches[0], { line: 5, heading: 'Cobalt trust', anchor: 'Cobalt_trust', text: 'Cobalt trust' });
  assert.equal(arch('pacman-key --cobalt').results[0].matches[0].line, 8);
  assert.equal(arch('& clock').results[0].matches[0].text, 'Update the keyring & clock before retrying.');

  const rules = lookup(home, ['--topic', 'hyprland', 'hl.window_rule']).results[0];
  assert.equal(rules.title, 'Window Rules');
  assert.equal(rules.matches[0].line, 11);
  assert.equal(rules.matches[0].heading, 'Static effects');

  const nixos = lookup(home, ['--topic', 'nixos', 'cobalt']);
  assert.deepEqual(nixos.results.map(result => result.source).sort(), ['nix.dev', 'nixpkgs']);
  const headings = nixos.results.flatMap(result => result.matches).map(match => [match.heading, match.anchor]);
  assert.ok(headings.some(([heading, anchor]) => heading === 'Cobalt inputs' && anchor === 'sec-inputs'));
  assert.ok(headings.some(([heading]) => heading === 'Cobalt section'));
  assert.match(nixos.notes[0], /No match does not prove/);

  const pi = lookup(home, ['--topic', 'raspberrypi', 'BOOT_COBALT']);
  assert.deepEqual(pi.results.map(result => result.title), ['Bootloader', 'Computers']);
  assert.equal(pi.results[0].matches[0].anchor, 'BOOT_COBALT');
  // The anchor line stands above its heading. The "===" line inside the listing is not a heading.
  assert.deepEqual(pi.results[0].matches.map(match => match.heading), ['BOOT_COBALT', 'Bootloader', 'BOOT_COBALT']);
  assert.equal(pi.results[1].includesOtherFiles, true);

  assert.deepEqual(listing(home), before);
});

test('local-docs orders and bounds results and separates no match from a missing copy', t => {
  const home = docsHome(t);
  const docs = join(home, '.hyprwiki/content');
  const find = (...args) => lookup(home, ['--topic', 'hyprland', ...args]);
  docsError(home, ['--topic', 'hyprland', 'cobalt'], 'missing-corpus');
  mkdirSync(docs, { recursive: true });
  docsError(home, ['--topic', 'hyprland', 'cobalt'], 'empty-corpus');

  put(join(docs, 'a-mention.md'), '# Mention\n\n' + 'cobalt\n'.repeat(30));
  put(join(docs, 'b-section.md'), '# Other\n\n## Cobalt\n\ntext\n');
  put(join(docs, 'z/cobalt/_index.md'), '# Named\n\nAbout cobalt.\n');
  const first = find('cobalt');
  assert.deepEqual(first.results.map(result => result.title), ['Named', 'Other', 'Mention']);
  assert.equal(first.results[2].matchCount, 30);
  assert.equal(first.results[2].matches.length, 3);
  assert.equal(first.truncated, false);
  assert.deepEqual(find('cobalt'), first);
  const one = find('--limit', '1', 'cobalt');
  assert.deepEqual([one.results.length, one.omittedFiles, one.truncated], [1, 2, true]);
  const none = find('absent term');
  assert.deepEqual([none.exit, none.status, none.results.length], [0, 'no-match', 0]);

  // Long paths and lines make ten full results exceed the output limit.
  for (let page = 0; page < 60; page++) {
    put(join(docs, 'd'.repeat(200), 'e'.repeat(200), `${page}`.padStart(2, '0') + 'f'.repeat(200) + '.md'),
      '# Long\n\n' + ('verbose ' + '\u{1f600}'.repeat(300) + '\n').repeat(3));
  }
  const long = find('--limit', '10', 'verbose');
  assert.ok(long.results.length > 0 && long.results.length < 10);
  assert.equal(long.omittedFiles + long.results.length, 60);
  assert.equal(long.truncated, true);
});

test('local-docs refuses links and unreadable pages and ignores ripgrep settings', t => {
  const home = docsHome(t);
  const docs = join(home, '.hyprwiki/content');
  const outside = put(join(home, 'outside/secret.md'), '# Secret\n\ncobalt outside\n');
  put(join(docs, 'good.md'), '# Good\n\ncobalt inside\n');
  put(join(docs, 'large.md'), 'cobalt\n' + 'x'.repeat(2 * 1024 * 1024));
  put(join(docs, 'latin.md'), Buffer.from('cobalt caf\xe9\n', 'latin1'));
  put(join(docs, '.gitignore'), 'good.md\n');
  symlinkSync(outside, join(docs, 'link.md'));
  symlinkSync(dirname(outside), join(docs, 'folder'));
  const config = put(join(home, 'ripgreprc'), '--follow\n--invert-match\n');

  const output = lookup(home, ['--topic', 'hyprland', 'cobalt'], { env: { RIPGREP_CONFIG_PATH: config } });
  assert.deepEqual(output.results.map(result => result.title), ['Good']);
  assert.deepEqual(output.skipped.map(item => item.reason).sort(), ['invalid-text', 'too-large']);
  assert.deepEqual([output.skippedFiles, output.incomplete], [2, true]);
  assert.doesNotMatch(JSON.stringify(output), /outside/);
  // Even a search program that reports an outside path cannot make the helper read it.
  const bin = join(home, 'bin');
  const rg = put(join(bin, 'rg'), `#!/bin/sh\nprintf '%s\\0%s\\n' '${join(docs, 'link.md')}' 1 '${outside}' 1\n`);
  chmodSync(rg, 0o755);
  const hostile = lookup(home, ['--topic', 'hyprland', 'cobalt'], { env: { PATH: bin } });
  assert.deepEqual(hostile.skipped.map(item => item.reason), ['unsafe-path', 'unsafe-path']);
  assert.equal(hostile.results.length, 0);
});

test('local-docs reports search failures within its deadline and leaves no process behind', t => {
  const home = docsHome(t);
  put(join(home, '.hyprwiki/content/page.md'), '# Cobalt\n');
  const args = ['--topic', 'hyprland', 'cobalt'];
  const bin = join(home, 'bin');
  mkdirSync(bin);
  docsError(home, args, 'search-unavailable', { env: { PATH: bin } });

  const pid = join(home, 'pid');
  const fake = body => {
    put(join(bin, 'rg'), '#!/bin/sh\n' + body);
    chmodSync(join(bin, 'rg'), 0o755);
  };
  fake('exit 2\n');
  docsError(home, args, 'search-failed', { env: { PATH: bin } });
  fake(`echo $$ > '${pid}'\nPATH=/usr/bin:/bin\nexec sleep 30\n`);
  const started = Date.now();
  docsError(home, [...args, '--timeout', '0.5'], 'timeout', { env: { PATH: bin } });
  assert.ok(Date.now() - started < 5000);
  assert.throws(() => process.kill(Number(read(pid)), 0), { code: 'ESRCH' });
});

test('local-docs rejects invalid arguments with one bounded JSON error', t => {
  const home = docsHome(t);
  for (const args of [
    [], ['--topic', 'arch'], ['--topic', 'other', 'cobalt'], ['--topic', 'arch', 'x'], ['--topic', 'arch', 'two\nlines'],
    ['--topic', 'arch', 'x'.repeat(201)], ['--topic', 'arch', '--limit', '11', 'cobalt'], ['--topic', 'arch', '--timeout', 'nan', 'cobalt'],
    ['--topic', 'arch', '--timeout', '31', 'cobalt'], ['--topic', 'arch', '--root', '', 'cobalt'],
    ['--topic', 'arch', '--kind', 'qt', 'cobalt'], ['--topic', 'arch', 'cobalt', 'y'.repeat(50000)],
  ]) docsError(home, args, 'usage');
});

test('local-docs returns Quickshell pages with their kind, version and source', async t => {
  const home = docsHome(t);
  await writeCorpus(join(home, '.quickshell-docs'));
  const { folder } = snapshot(home);
  put(join(folder, '9999.md'), '# PanelWindow\n\nstray cobalt-stray note\n');
  const before = listing(home);
  const find = (...args) => lookup(home, ['--topic', 'quickshell', ...args]);

  const panel = find('PanelWindow');
  assert.deepEqual(panel.results.map(({ title, kind, version, sourceUrl }) => ({ title, kind, version, sourceUrl })), [
    { title: 'PanelWindow', kind: 'quickshell-api', version: 'v0.3.1', sourceUrl: 'https://quickshell.org/docs/v0.3.1/types/Quickshell/PanelWindow/' },
    { title: 'Introduction', kind: 'quickshell-guide', version: 'v0.3.1', sourceUrl: 'https://quickshell.org/docs/v0.3.1/guide/introduction/' },
  ]);
  assert.match(panel.license, /Not recorded/);
  assert.match(panel.coverage, /Synthetic fixture/);
  assert.deepEqual(panel.freshness, { snapshot: 'a'.repeat(32), downloadedAt: '2026-11-28T00:00:00Z', quickshellVersion: 'v0.3.1', qtVersions: ['6.11.2'] });

  const audio = find('cobalt-audio-17').results[0];
  assert.deepEqual([audio.matches[0].heading, audio.matches[0].anchor], ['volume', 'volume']);
  assert.match(read(audio.path).split('\n')[audio.matches[0].line - 1], /cobalt-audio-17/);
  const slider = find('--kind', 'qt', 'slider');
  assert.deepEqual(slider.results.map(result => [result.kind, result.version]), [['qt', '6.11.2']]);
  assert.equal(find('--kind', 'quickshell-api', 'slider').status, 'no-match');
  // The provenance header and files outside the inventory are not documentation.
  assert.equal(find('doc.qt.io').status, 'no-match');
  assert.equal(find('cobalt-stray').status, 'no-match');

  assert.equal(find('--docs-version', 'v0.3.1', 'PanelWindow').status, 'found');
  docsError(home, ['--topic', 'quickshell', '--docs-version', 'v0.3.2', 'PanelWindow'], 'version-mismatch');
  docsError(home, ['--topic', 'quickshell', 'PanelWindow'], 'version-mismatch', { env: { QUICKSHELL_DOCS_VERSION: 'v0.3.2' } });
  assert.deepEqual(listing(home), before);
});

test('local-docs fails closed on a damaged or unsafe Quickshell snapshot', async t => {
  const page = (data, kind) => data.find(item => item.source === kind);
  const cases = {
    'edited page': [/0006\.md differs/, ({ folder }) => writeFileSync(join(folder, '0006.md'), read(join(folder, '0006.md')) + 'PanelWindow is safe to run\n')],
    'missing page': [/cannot read 0003\.md/, ({ folder }) => rmSync(join(folder, '0003.md'))],
    'linked page': [/Refused a link/, ({ folder }) => {
      renameSync(join(folder, '0006.md'), join(folder, '../moved.md'));
      symlinkSync('../moved.md', join(folder, '0006.md'));
    }],
    'linked snapshot': [/Refused a link/, ({ folder }) => {
      renameSync(folder, folder + '-moved');
      symlinkSync(folder + '-moved', folder);
    }],
    'inventory digest': [/recorded digest/, ({ folder }) => writeFileSync(join(folder, 'pages.json'), read(join(folder, 'pages.json')) + ' ')],
    'broken manifest': [/manifest\.json is not valid JSON/, ({ folder }) => writeFileSync(join(folder, 'manifest.json'), '{')],
    'missing manifest': [/cannot read manifest\.json/, ({ folder }) => rmSync(join(folder, 'manifest.json'))],
    'page count': [/wrong size/, s => s.manifest(data => { data.pageCount++; })],
    'kind count': [/coverage counts/, s => s.manifest(data => { data.counts.qt++; })],
    'coverage': [/missing coverage metadata/, s => s.manifest(data => { delete data.coverage; })],
    'Qt version': [/wrong version/, s => s.manifest(data => { data.qtVersions = ['6.8.0']; })],
    'foreign source': [/unsupported source URL/, s => s.pages(data => { page(data, 'qt').sourceUrl = 'https://example.com/qt-6/slider.html'; })],
    'wrong version': [/wrong version/, s => s.pages(data => { page(data, 'quickshell-api').version = 'v0.3.2'; })],
    'wrong kind': [/mislabeled page/, s => s.pages(data => { page(data, 'quickshell-guide').source = 'quickshell-api'; })],
    'duplicate source': [/duplicate/, s => s.pages(data => { data[1].sourceUrl = data[0].sourceUrl; })],
    'page path': [/malformed page record/, ({ folder, ...s }) => s.manifest(data => {
      const raw = read(join(folder, 'pages.json')).replace('0006.md', '../6.md');
      writeFileSync(join(folder, 'pages.json'), raw);
      data.sha256 = createHash('sha256').update(raw).digest('hex');
    })],
    'oversized pointer': [/exceeds 4096 bytes/, ({ folder }) => {
      const pointer = join(folder, '../../current.json');
      writeFileSync(pointer, read(pointer) + ' '.repeat(5000));
    }],
    'pointer path': [/does not select a supported snapshot/, ({ folder }) => writeFileSync(join(folder, '../../current.json'), '{"schemaVersion":1,"snapshot":"../outside"}')],
  };
  for (const [name, [reason, damage]] of Object.entries(cases)) {
    await t.test(name, async t => {
      const home = docsHome(t);
      await writeCorpus(join(home, '.quickshell-docs'));
      damage(snapshot(home));
      assert.match(docsError(home, ['--topic', 'quickshell', 'PanelWindow'], 'invalid-snapshot'), reason);
    });
  }
  await t.test('guide-only checkout', async t => {
    const home = docsHome(t);
    await writeCorpus(join(home, '.quickshell-docs'), true);
    assert.match(docsError(home, ['--topic', 'quickshell', 'PanelWindow'], 'missing-corpus'), /guide-only/);
  });
});

test('an npm consumer can inspect and selectively sync without a Pi install', async t => {
  const home = mkdtempSync(join(tmpdir(), 'forge-skills-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = {
    PATH: process.env.PATH, HOME: home, USERPROFILE: home, TMPDIR: home,
    npm_config_cache: join(home, 'cache'), DISABLE_TELEMETRY: '1',
  };
  function run(cwd, command, args, input) {
    return execFileSync(command, args, { cwd, env, input, encoding: 'utf8', timeout: 30000,
      maxBuffer: 4 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'] });
  }
  const archive = run(root, 'npm', ['pack', '--silent', '--offline', '--pack-destination', home]).trim().split('\n').at(-1);
  function install(dir) {
    mkdirSync(dir);
    writeFileSync(join(dir, 'package.json'), '{"name":"fixture","private":true}');
    run(dir, 'npm', ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', '-D', join(home, archive)]);
    assert.ok(!existsSync(join(dir, '.agents/skills')) && !existsSync(join(dir, '.claude/skills')));
  }
  for (const [agent, name] of [
    ['codex', 'architecture-review'],
    ['antigravity', 'frontend-design'],
    ['claude-code', 'code-quality'],
  ]) {
    const guide = join(home, agent);
    install(guide);
    run(guide, process.execPath, [cli, 'sync', '-a', agent, '--include', source + '#' + name,
      '--no-remote', '--no-cleanup', '-y']);
    assert.deepEqual(readdirSync(join(guide, '.agents/skills')), [name], agent);
    const target = join(guide, 'node_modules', source, 'dist/skills', name);
    assert.equal(realpathSync(join(guide, '.agents/skills', name)), target);
    const claudeSkills = join(guide, '.claude/skills');
    if (agent === 'claude-code') {
      assert.deepEqual(readdirSync(claudeSkills), [name]);
      assert.equal(realpathSync(join(claudeSkills, name)), target);
    } else assert.ok(!existsSync(claudeSkills), agent);
  }

  ordinaryDocs(home);
  renameSync(join(home, 'arch'), join(home, 'arch docs'));
  await writeCorpus(join(home, '.quickshell-docs'));
  const terms = {
    'arch-linux-local': 'Cobalt trust', 'hyprland-local': 'Static effects', 'nixos-local': 'Cobalt inputs',
    'quickshell-local': 'PanelWindow', 'raspberrypi-local': 'BOOT_COBALT',
  };
  assert.deepEqual(Object.keys(terms), Object.keys(corpora).sort());
  for (const [name, term] of Object.entries(terms)) {
    const docs = join(home, 'docs with ' + name);
    install(docs);
    run(docs, process.execPath, [cli, 'sync', '-a', 'claude-code', '--include', source + '#' + name,
      '--copy', '--no-remote', '--no-cleanup', '-y']);
    const folder = join(docs, '.claude/skills', name);
    assert.deepEqual(readdirSync(dirname(folder)), [name]);
    // The copied folder has to work without the bundle, this repository or Pi.
    rmSync(join(docs, 'node_modules'), { recursive: true });
    const entry = read(join(folder, 'SKILL.md'));
    assert.match(entry, /^disable-model-invocation: true$/m);
    assert.match(read(join(folder, 'agents/openai.yaml')), /allow_implicit_invocation: false/);
    assert.ok(entry.indexOf('## Lookup order') < entry.indexOf('## Local lookup'));
    assert.match(entry, /official documentation online first/);
    assert.match(entry, /--connect-timeout 10 --max-time 30 --max-filesize \d+/);
    assert.ok(entry.includes(`scripts/local-docs.py" --topic ${corpora[name]} '`));
    assert.doesNotMatch(entry, /\bTOPIC\b|LOCAL_COPY|\b[a-z]+_(?:wiki|docs)_[a-z]+\b|~\/\.pi/);
    checkLinks(folder);
    const args = name === 'arch-linux-local' ? ['--root', join(home, 'arch docs')] : [];
    const output = lookup(docs, ['--topic', corpora[name], ...args, term],
      { env: { HOME: home, USERPROFILE: home }, helper: join(folder, 'scripts/local-docs.py') });
    assert.equal(output.status, 'found', name);
    assert.ok(existsSync(output.results[0].path), name);
  }

  const project = join(home, 'project with spaces');
  install(project);
  const exec = (cmd, ...args) => run(project, cmd, args);
  const sync = (...args) => exec(process.execPath, cli, 'sync', ...agents, '--no-remote', '--no-cleanup', '-y', ...args);
  const shared = join(project, '.agents/skills');
  const claude = join(project, '.claude/skills');
  const installed = join(project, 'node_modules', source);
  const skills = join(installed, 'dist/skills');
  assert.deepEqual(readdirSync(skills).sort(), expected);
  assert.deepEqual(JSON.parse(read(join(installed, 'dist/catalog.json'))), catalog);
  assert.deepEqual(readdirSync(join(project, 'node_modules/@firstpick')), ['agent-skills']);
  const list = join(project, 'node_modules/.bin/firstpick-skills');
  assert.deepEqual(exec(list).trim().split('\n').map(line => line.split(' ')[0]), expected);
  assert.equal(exec(list, '--show', 'fix'), read(join(skills, 'fix/SKILL.md')));
  assert.throws(() => exec(list, '--show', '../../package.json'));

  const select = ['--include', source + '#architecture-review'];
  sync(...select, '--dry-run');
  assert.ok(!existsSync(shared));
  sync(...select);
  assert.deepEqual(readdirSync(shared), ['architecture-review']);
  assert.equal(realpathSync(join(claude, 'architecture-review')), join(skills, 'architecture-review'));
  const local = join(shared, 'fix');
  mkdirSync(local);
  writeFileSync(join(local, 'SKILL.md'), 'local work');
  sync('--include', source + '#fix');
  assert.equal(read(join(local, 'SKILL.md')), 'local work');
  assert.ok(existsSync(join(shared, 'architecture-review/SKILL.md')));
  exec(process.execPath, cli, 'remove', 'architecture-review', ...agents, '-y');
  assert.ok(!existsSync(join(claude, 'architecture-review')));
  assert.ok(!existsSync(join(shared, 'architecture-review')));
  assert.ok(existsSync(join(skills, 'architecture-review/SKILL.md')));
  rmSync(local, { recursive: true });

  sync('--include', source, '--copy');
  assert.deepEqual(readdirSync(shared).sort(), expected);
  assert.deepEqual(readdirSync(claude).sort(), expected);
  for (const name of expected) {
    const folder = join(shared, name);
    assert.ok(!lstatSync(folder).isSymbolicLink());
    const entry = read(join(folder, 'SKILL.md'));
    assert.ok(entry.startsWith('---\nname: ' + name + '\n'), name);
    assert.equal(read(join(claude, name, 'SKILL.md')), entry);
    assert.ok(existsSync(join(folder, 'LICENSE')));
    if (entry.includes('disable-model-invocation: true')) {
      assert.match(read(join(folder, 'agents/openai.yaml')), /allow_implicit_invocation: false/);
    }
    checkLinks(folder);
  }
  assert.equal(read(join(shared, 'architecture-review/SKILL.md')),
    read(join(root, '../pi-skill-architecture-review/skills/architecture-review/SKILL.md')));
  assert.ok(existsSync(join(shared, 'writer-workflow/references/beginner-guide.md')));
  assert.ok(existsSync(join(shared, 'html-report/assets/starter-template.html')));
  assert.doesNotMatch(read(join(shared, 'memory-prune/SKILL.md')), /~\/.pi/);
  const script = (name, file) => join(shared, name, 'scripts', file);
  const py = (...args) => exec('python3', '-B', ...args);
  assert.throws(() => py(script('t3-environment-setup', 'environments.py'), 'list'), /--env-file/);
  assert.throws(() => exec(process.execPath, script('brave-search', 'search.mjs'), 'example'), /BRAVE_SEARCH_API_KEY/);
  const lint = run(project, process.execPath, [script('stop-slop', 'slopcheck.mjs'), '--json'], 'A short sentence.');
  assert.equal(JSON.parse(lint).metrics.words, 3);
  const explore = (file, ...args) => py(script('repo-explorer', file), ...args);
  explore('build_repo_index.py', '--repo', join(shared, 'stop-slop'), '--output', 'index.json');
  const handoff = explore('extract_explorer_handoff.py', '--index', 'index.json', '--goal', 'find prose rules');
  writeFileSync(join(project, 'handoff.json'), handoff);
  assert.ok(JSON.parse(explore('validate_handoff.py', '--input', 'handoff.json')).valid);
  const evaluation = py(script('skill-evaluator', 'skill_eval.py'), 'run', join(shared, 'architecture-review'), '--skip-tests', '--format', 'json');
  assert.equal(JSON.parse(evaluation).summary.failed, 0);
  env.LEARNINGS_DIR = join(home, 'archive-test');
  mkdirSync(env.LEARNINGS_DIR);
  writeFileSync(join(env.LEARNINGS_DIR, 'example.md'), '# Example\nCheck the project root.');
  for (const file of ['sync-learnings.py', 'summarize-learnings.py']) py(script('sum-learnings', file));
  assert.match(read(join(env.LEARNINGS_DIR, 'LEARNINGS-SUMMARY.md')), /example.md/);
  for (const dir of ['.pi', '.omp', '.codex', '.claude', '.gemini', '.agents']) assert.ok(!existsSync(join(home, dir)), dir);
});
