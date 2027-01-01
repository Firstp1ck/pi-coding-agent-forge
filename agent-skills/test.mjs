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

// Runs assertions against the helper's own functions, for states that a command line cannot set up reliably.
function checkHelper(home, code) {
  const setup = 'import importlib.util, os, sys\n'
    + 'spec = importlib.util.spec_from_file_location("local_docs", sys.argv[1])\n'
    + 'docs = importlib.util.module_from_spec(spec)\nspec.loader.exec_module(docs)\n'
    + 'def failure(call):\n    try:\n        call()\n    except docs.LookupFailure as error:\n        return error.code\n';
  const result = spawnSync(python, ['-B', '-c', setup + code, docsHelper], {
    cwd: home, env: { PATH: process.env.PATH, HOME: home }, encoding: 'utf8', timeout: 30000,
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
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
  assert.equal(long.omittedFiles + long.results.length, 40);
  assert.deepEqual([long.uninspectedFiles, long.truncated, long.incomplete], [20, true, true]);
});

test('local-docs says when the candidate limit hid pages, also without a result', t => {
  const home = docsHome(t);
  const page = (name, script, body) => put(join(home, 'docs', name + '.html'),
    `<title>${name}</title><script>${script}</script><main><h2>${body}</h2></main>`);
  for (let index = 0; index < 40; index++) page(`noise${index}`, 'cobalt '.repeat(5), 'Other');
  const find = () => lookup(home, ['--topic', 'arch', '--root', join(home, 'docs'), 'cobalt']);
  const complete = find();
  assert.deepEqual([complete.status, complete.uninspectedFiles, complete.truncated, complete.incomplete], ['no-match', 0, false, false]);
  page('real', '', 'Cobalt heading');
  const hidden = find();
  assert.deepEqual([hidden.status, hidden.omittedFiles, hidden.uninspectedFiles, hidden.truncated, hidden.incomplete],
    ['no-match', 0, 1, true, true]);
});

test('local-docs shortens the best result before it gives up on the output limit', t => {
  const home = docsHome(t);
  const wide = '\u{1f600}'.repeat(300);
  const file = put(join(home, '.hyprwiki/content', ...Array(5).fill('\u{1f600}'.repeat(60)), 'wide.md'), `# ${wide}\n\n` + `## cobalt ${wide}\n\n`.repeat(3));
  const output = lookup(home, ['--topic', 'hyprland', 'cobalt']);
  assert.equal(output.status, 'found');
  assert.deepEqual([output.results[0].path, output.results[0].matches.length, output.results[0].matches[0].line], [file, 1, 3]);
  assert.deepEqual([output.truncated, output.omittedFiles], [true, 0]);
  checkHelper(home, `
result = {"path": "/" + "x" * docs.MAX_OUTPUT, "title": "t", "matches": []}
assert failure(lambda: docs.fit({"results": [result], "omittedFiles": 0, "truncated": False})) == "output-limit"
`);
});

test('local-docs checks its deadline while it parses, ranks and finishes', t => {
  const home = docsHome(t);
  put(join(home, '.hyprwiki/content/page.md'), '# Cobalt\n');
  const output = checkHelper(home, `
class Checks(docs.Deadline):
    """Expires after a number of checks, so that no test depends on real time."""
    def __init__(self, count):
        self.count = count
    def remaining(self):
        self.count -= 1
        if self.count < 0:
            raise docs.LookupFailure("timeout", "expired")
        return 10.0

plenty = Checks(10 ** 6)
text = "cobalt line\\n" * 2000
page = docs.parse_text(text, "markdown", plenty)
assert len(page.blocks) == 2000
assert failure(lambda: docs.parse_text(text, "markdown", Checks(3))) == "timeout"
assert failure(lambda: docs.parse_html("<p>cobalt</p>" * 2000, Checks(3))) == "timeout"
assert failure(lambda: docs.parse_html("<pre>" + text + "</pre>", Checks(3))) == "timeout"
pattern = docs.re.compile("cobalt")
assert failure(lambda: docs.describe(page, [], pattern, "cobalt", Checks(3))) == "timeout"

# A deadline that passes inside one page ends the lookup. It is not a skipped page.
def expired(*_):
    raise docs.LookupFailure("timeout", "expired")
parse_text, docs.parse_text = docs.parse_text, expired
assert failure(lambda: docs.search_files("hyprland", "cobalt", None, 5, docs.Deadline(20))) == "timeout"
docs.parse_text = parse_text

# A deadline that passes while the result is fitted must not print success.
fit = docs.fit
def slow_fit(payload):
    docs.time.monotonic = lambda now=docs.time.monotonic(): now + 60
    return fit(payload)
docs.fit = slow_fit
sys.argv[1:] = ["--topic", "hyprland", "cobalt"]
assert docs.main() == 1
`);
  assert.equal(JSON.parse(output).error.code, 'timeout');
});

test('local-docs matches punctuation literally and never as an empty name', async t => {
  const home = docsHome(t);
  put(join(home, 'docs/Script_only.html'), '<title>Script only</title><script>__x__</script><main><p>Nothing</p></main>');
  const find = () => lookup(home, ['--topic', 'arch', '--root', join(home, 'docs'), '__']);
  assert.equal(find().status, 'no-match');
  put(join(home, 'docs/Literal.html'), '<title>Literal</title><main><h2>Other</h2><p>def __init__</p></main>');
  assert.deepEqual(find().results.map(result => [result.title, result.matchCount]), [['Literal', 1]]);
  await writeCorpus(join(home, '.quickshell-docs'));
  assert.equal(lookup(home, ['--topic', 'quickshell', '__']).status, 'no-match');
});

test('local-docs keeps reading below the folder it opened when a path is replaced', t => {
  const home = docsHome(t);
  const docs = join(home, 'docs');
  put(join(docs, 'guide/page.md'), 'inside');
  put(join(home, 'outside/page.md'), 'outside');
  put(join(home, 'outside/guide/page.md'), 'outside');
  checkHelper(home, `
home = os.getcwd()
root = os.path.join(home, "docs")
page = os.path.join(root, "guide", "page.md")
outside = os.path.join(home, "outside")
assert docs.ANCHORED == (sys.platform != "win32")
if docs.ANCHORED:
    with docs.Folder(root) as folder:
        assert folder.read(page, 100) == b"inside"
        # The root path now leads elsewhere, but the opened folder does not.
        os.rename(root, root + "-old")
        os.symlink(outside, root)
        assert folder.read(page, 100) == b"inside"
        os.unlink(root)
        os.rename(root + "-old", root)
        # A folder between the root and the page becomes a link.
        os.rename(os.path.join(root, "guide"), os.path.join(root, "old"))
        os.symlink(outside, os.path.join(root, "guide"))
        assert failure(lambda: folder.read(page, 100)) == "unsafe-path"
        for path in (os.path.join(outside, "page.md"), os.path.join(root, "..", "outside", "page.md"), root):
            assert failure(lambda: folder.read(path, 100)) == "unsafe-path"
        assert failure(lambda: folder.read(os.path.join(root, "old"), 100)) == "unsafe-path"
        assert failure(lambda: folder.read(os.path.join(root, "old", "page.md"), 3)) == "too-large"
    docs.ANCHORED = False
with docs.Folder(root) as folder:
    assert failure(lambda: folder.read(page, 100)) == "unsafe-path"
    assert folder.read(os.path.join(root, "old", "page.md"), 100) == b"inside"
`);
  const note = checkHelper(home, `
docs.ANCHORED = False
sys.argv[1:] = ["--topic", "hyprland", "--root", os.path.join(os.getcwd(), "docs", "old"), "inside"]
assert docs.main() == 0
`);
  assert.match(JSON.parse(note).notes.at(-1), /only a copy that nothing else is changing/);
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
  let before = listing(home);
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

  const gaps = Array.from({ length: 7 }, (_, index) => ({ url: `https://doc.qt.io/qt-6/gap${index}.html`, status: 404 }));
  snapshot(home).manifest(data => { data.unavailableQtPages = gaps; });
  before = listing(home);
  assert.deepEqual(find('gap0').unavailableQtPages, { count: 7, first: gaps.slice(0, 5) });
  assert.equal(find('--docs-version', 'v0.3.1', 'PanelWindow').status, 'found');
  docsError(home, ['--topic', 'quickshell', '--docs-version', 'v0.3.2', 'PanelWindow'], 'version-mismatch');
  docsError(home, ['--topic', 'quickshell', 'PanelWindow'], 'version-mismatch', { env: { QUICKSHELL_DOCS_VERSION: 'v0.3.2' } });
  assert.deepEqual(listing(home), before);
});

test('local-docs reads a snapshot in folders that it may search but not list', {
  // Root can list every folder, and only Linux has a folder handle that needs no read permission.
  skip: process.platform !== 'linux' || process.getuid() === 0,
}, async t => {
  const home = docsHome(t);
  await writeCorpus(join(home, '.quickshell-docs'));
  const { folder } = snapshot(home);
  const folders = [folder, dirname(folder), dirname(dirname(folder))];
  const args = ['--topic', 'quickshell', 'PanelWindow'];
  let found, linked;
  try {
    for (const path of folders) chmodSync(path, 0o100);
    assert.throws(() => readdirSync(folder), { code: 'EACCES' });
    found = lookup(home, args);
    // A link is still refused through the same kind of handle.
    chmodSync(dirname(folder), 0o700);
    renameSync(folder, folder + '-moved');
    symlinkSync(folder + '-moved', folder);
    chmodSync(dirname(folder), 0o100);
    linked = docsError(home, args, 'invalid-snapshot');
  } finally {
    // The cleanup has to list the folders again.
    for (const path of [...folders].reverse()) chmodSync(path, 0o700);
  }
  assert.equal(found.results[0].title, 'PanelWindow');
  assert.match(linked, /Refused a link/);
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
    'coverage': [/malformed coverage metadata/, s => s.manifest(data => { delete data.coverage; })],
    'Qt version': [/wrong version/, s => s.manifest(data => { data.qtVersions = ['6.8.0']; })],
    'boolean pointer schema': [/current\.json does not select/, ({ folder }) => writeFileSync(join(folder, '../../current.json'),
      JSON.stringify({ schemaVersion: true, snapshot: 'a'.repeat(32) }))],
    'boolean manifest schema': [/does not describe the selected/, s => s.manifest(data => { data.schemaVersion = true; })],
    'fractional schema': [/does not describe the selected/, ({ folder }) => writeFileSync(join(folder, 'manifest.json'),
      read(join(folder, 'manifest.json')).replace('"schemaVersion":1', '"schemaVersion":1.0'))],
    'boolean count': [/malformed page counts/, s => s.manifest(data => { data.counts.qt = true; })],
    'text page count': [/malformed page counts/, s => s.manifest(data => { data.pageCount = String(data.pageCount); })],
    'missing inventory count': [/malformed page counts/, s => s.manifest(data => { delete data.quickshellInventoryCount; })],
    'missing download time': [/download time/, s => s.manifest(data => { delete data.downloadedAt; })],
    'local download time': [/download time/, s => s.manifest(data => { data.downloadedAt = '2026-11-28T00:00:00+01:00'; })],
    'impossible download time': [/download time/, s => s.manifest(data => { data.downloadedAt = '2026-02-30T00:00:00Z'; })],
    'repeated Qt version': [/invalid version metadata/, s => s.manifest(data => { data.qtVersions = ['6.11.2', '6.11.2']; })],
    'unused Qt version': [/Qt versions do not match/, s => s.manifest(data => { data.qtVersions.push('6.8.0'); })],
    'foreign unavailable page': [/unsupported source URL/, s => s.manifest(data => {
      data.unavailableQtPages = [{ url: 'https://example.com/x.html', status: 404 }]; })],
    'unavailable page status': [/malformed coverage metadata/, s => s.manifest(data => {
      data.unavailableQtPages = [{ url: 'https://doc.qt.io/qt-6/x.html', status: true }]; })],
    'repeated unavailable page': [/listed twice/, s => s.manifest(data => {
      data.unavailableQtPages = ['', '#member'].map(anchor => ({ url: 'https://doc.qt.io/qt-6/x.html' + anchor, status: 404 })); })],
    'available unavailable page': [/listed as unavailable but is in the inventory/, s => s.manifest(data => {
      data.unavailableQtPages = [{ url: 'https://doc.qt.io/qt-6/qml-qtquick-controls-slider.html#moved', status: 410 }]; })],
    'other release source': [/unsupported source URL or version/, s => s.pages(data => {
      const api = page(data, 'quickshell-api');
      api.sourceUrl = api.sourceUrl.replace('v0.3.1', 'v0.3.0'); })],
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

// Runs the documented fetch command from a skill with a stand-in for curl.
function fetchPage(home, entry, { version = '8.4.0', body = 'page', code = 0, http = '200 ' }) {
  const bin = join(home, 'bin');
  const args = join(home, 'curl arguments');
  rmSync(args, { force: true });
  put(join(bin, 'curl'), `#!/bin/sh
if [ "$1" = --version ]; then echo 'curl ${version} (fixture)'; exit 0; fi
printf '%s\\n' "$@" > '${args}'
while [ $# -gt 0 ]; do [ "$1" = --output ] && printf '%s' '${body}' > "$2"; shift; done
printf '%s' '${http}'
exit ${code}
`);
  chmodSync(join(bin, 'curl'), 0o755);
  const pages = join(home, 'pages');
  rmSync(pages, { recursive: true, force: true });
  mkdirSync(pages);
  const recipe = entry.match(/^ {3}```sh\n([\s\S]*?)^ {3}```$/m)[1].replace(/^ {3}/gm, '');
  const result = spawnSync('/bin/sh', ['-c', recipe], {
    cwd: home, env: { PATH: bin + ':/usr/bin:/bin', HOME: home, TMPDIR: pages }, encoding: 'utf8', timeout: 30000 });
  return { ...result, files: readdirSync(pages).map(name => join(pages, name)), args: existsSync(args) ? read(args).split('\n') : null };
}

function checkFetch(home, entry) {
  const ok = fetchPage(home, entry, {});
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.files.length, 1);
  assert.equal(ok.stdout, `Complete page: ${ok.files[0]}\n`);
  assert.equal(read(ok.files[0]), 'page');
  assert.equal(ok.args[0], '-q');
  for (const [flag, value] of [['--proto', '=https'], ['--connect-timeout', '10'], ['--max-time', '30'], ['--max-filesize', '2000000']]) {
    assert.equal(ok.args[ok.args.indexOf(flag) + 1], value);
  }
  assert.ok(ok.args.includes('--fail') && ok.args.includes('--globoff'));
  assert.ok(!ok.args.some(arg => /^(-L|--location.*)$/.test(arg)));
  for (const [failed, reason] of [
    [{ code: 63, body: 'partial' }, /curl: 63/],
    [{ code: 28, body: 'partial' }, /curl: 28/],
    [{ code: 22, http: '403 ', body: 'Access denied' }, /curl: 22, HTTP: 403/],
    [{ code: 6, http: '000 ', body: '' }, /curl: 6, HTTP: 000/],
    [{ http: '302 https://docs.example/new', body: 'Moved' }, /HTTP: 302 https:\/\/docs\.example\/new/],
    [{ http: '204 ', body: '' }, /HTTP: 204/],
    [{ body: '' }, /No page/],
  ]) {
    const result = fetchPage(home, entry, failed);
    assert.notEqual(result.status, 0, JSON.stringify(failed));
    assert.deepEqual([result.stdout, result.files], ['', []], JSON.stringify(failed));
    assert.match(result.stderr, reason);
  }
  for (const version of ['7.88.1', '8.3.0']) {
    const old = fetchPage(home, entry, { version });
    assert.notEqual(old.status, 0);
    assert.deepEqual([old.args, old.files], [null, []], 'an old curl must not start a transfer');
  }
  assert.equal(fetchPage(home, entry, { version: '9.0.1' }).status, 0);
}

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
    assert.doesNotMatch(entry, /^disable-model-invocation:/m, name);
    assert.doesNotMatch(entry, /Use only on explicit user request/, name);
    assert.equal(read(join(folder, 'agents/openai.yaml')), 'policy:\n  allow_implicit_invocation: true\n', name);
    assert.ok(entry.indexOf('## Lookup order') < entry.indexOf('## Local lookup'));
    assert.match(entry, /official documentation online first/);
    checkFetch(docs, entry);
    assert.ok(entry.includes(`scripts/local-docs.py" --topic ${corpora[name]} '`));
    assert.doesNotMatch(entry, /\bTOPIC\b|LOCAL_COPY|\b[a-z]+_(?:wiki|docs)_[a-z]+\b|~\/\.pi/);
    checkLinks(folder);
    const reference = file => read(join(folder, 'references', file));
    if (name === 'nixos-local') {
      const policy = reference('troubleshooting-policy.md');
      assert.match(policy, /^2\. Follow the lookup order in SKILL\.md, including offline requests\./m);
      assert.match(policy, /^3\. Extract focused sections from that source\.$/m);
      assert.doesNotMatch(policy, /local sources|nixoswiki_|^4\. Online/m);
      const commands = [entry, policy, reference('safety-rules.md'), reference('non-nixos-host-policy.md')].join('\n')
        .match(/\bnix (?:flake check --no-build|flake metadata|eval|path-info)[^`\n]*[`\n]/g);
      // The one sentence in SKILL.md that names these commands also gives the flag.
      assert.deepEqual(commands.filter(command => !command.includes('--no-write-lock-file')),
        ['nix flake metadata`', 'nix eval`', 'nix path-info`']);
      assert.ok(commands.length >= 10);
    }
    if (name === 'quickshell-local') {
      const fallback = entry.slice(entry.indexOf('If you cannot run the helper'), entry.indexOf('## Cite'));
      assert.match(fallback, /do not read or cite the numbered pages/);
      assert.ok(['`current.json`', '`manifest.json`', 'SHA-256', '`pageCount`', 'quote the `title` and `text` of that record']
        .every((step, index, steps) => fallback.indexOf(step) > (index ? fallback.indexOf(steps[index - 1]) : 0)));
      for (const rule of [
        'Its `quickshellVersion` must be `vX.Y.Z` with decimal digits or exactly `master`. Reject `latest` and other aliases.',
        'Each `qtVersions` entry must be `6.MINOR` or `6.MINOR.PATCH`, with one to four digits per component after `6`.',
        '`quickshell-guide`: starts with `https://quickshell.org/docs/<quickshellVersion>/guide/`, and `version` equals `quickshellVersion`',
        '`quickshell-api`: starts with `https://quickshell.org/docs/<quickshellVersion>/types/`, and `version` equals `quickshellVersion`',
        '`qt`: is `https://doc.qt.io/qt-6/` followed by one `.html` file name, and `version` is one of `qtVersions`',
        "An address of another release fails this check, even if the record's `version` looks right",
      ]) assert.ok(fallback.includes(rule), rule);
      assert.match(fallback, /cannot make one of these checks, report the local copy as unverified and do not cite it/);
    }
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
