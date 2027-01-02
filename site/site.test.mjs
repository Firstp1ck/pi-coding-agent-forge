import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { build, suggestions } from './build.mjs';
import { catalog, ompSupport } from './catalog.mjs';
import { catalogSections, findMatches, setupLink } from './client.js';
import { examples } from './examples.mjs';
import { guides } from './guides.mjs';
import { fingerprint, groupNotes, noteHeadings, splitNotes } from './notes.mjs';
import { portableArguments, portableExamples } from './portable-examples.mjs';
import { relatedTools } from './related.mjs';
import { roamPlugins } from './roam.mjs';

const agentGuides = [
  ['codex', 'Codex', 'architecture-review', '$', '.codex/skills'],
  ['claude-code', 'Claude Code', 'code-quality', '/', '.claude/skills'],
  ['antigravity', 'Antigravity', 'frontend-design', '/', '.agent/skills'],
  ['github-copilot', 'GitHub Copilot', 'spec-vs-impl-checker', '/', '.github/skills'],
  ['cursor', 'Cursor', 'version-aware-docs', '/', '.cursor/skills'],
  ['opencode', 'OpenCode', 'bounded-agent-execution', '@', '.opencode/skills'],
  ['cline', 'Cline', 'validated-structured-output', '/', '.cline/skills'],
  ['kiro-cli', 'Kiro CLI', 'requirements-engineering', '/', '.kiro/skills'],
  ['qwen-code', 'Qwen Code', 'performance-boost', '/', '.qwen/skills'],
  ['grok', 'Grok Build CLI', 'acceptance-tester', '/', '.grok/skills'],
];

function cards(html) {
  return [...html.matchAll(/class="entry" href="packages\/([^/]+)\//g)].map(m => m[1]);
}

// Every plugin directory in the checkout, so a new one can't be forgotten. Snapshots live under dev/.
const roamIds = readdirSync(join(import.meta.dirname, '..')).filter(id => id.startsWith('pi-roam-'));

// Card commands split the package name from the rest. Copy and selection use the text alone.
function cardCommands(card) {
  return [...card.matchAll(/<code>(.*?)<\/code>/g)].map(m => m[1].replace(/<[^>]+>/g, ''));
}

function listing(html, id) {
  return html.split(`id="card-${id}">`)[1].split('</article>')[0];
}

test('highlight six ranked matches once and preserve all results across views', () => {
  const matches = ['Skill', 'Extension', 'Skill', 'Extension', 'Extension', 'Skill', 'Package', 'Skill', 'Plugin']
    .map((type, id) => ({id, type, ranked: id < 7}));
  const visible = options => catalogSections(matches, options).filter(group => group.count);
  const groups = visible();
  assert.deepEqual(groups.map(group => group.title),
    ['Most downloaded on npm', 'Packages', 'More skills', 'Pi Roam plugins']);
  assert.deepEqual(groups.map(group => group.preview.map(row => row.id)), [[0, 1, 2, 3, 4, 5], [6], [7], [8]]);
  assert.ok(groups.every(group => group.extra.length === 0));

  const skills = matches.filter(row => row.type === 'Skill');
  const filtered = catalogSections(skills, {type: 'Skill'}).filter(group => group.count);
  assert.deepEqual(filtered.map(group => group.title), ['Skills']);
  assert.deepEqual(filtered[0].preview, skills);

  const results = visible({query: 'editor', term: 'Editor'});
  assert.deepEqual(results.map(group => group.title), ['9 tools mention “Editor”']);
  assert.deepEqual(results[0].preview, matches.slice(0, 6));
  assert.deepEqual(results[0].extra, matches.slice(6));
  assert.equal(results[0].showAll, 'Show 3 more results');
  assert.equal(results[0].showFewer, 'Show fewer results');
  assert.ok(catalogSections([], {query: 'absent'}).every(group => !group.count));
});

test('list tools named after the search before tools that only mention it', () => {
  const search = (rows, query) => findMatches(rows
    .map(([title, text]) => ({title, id: 'pi-skill-' + title.toLowerCase().replaceAll(' ', '-'), name: '@firstpick/x', search: title + ' ' + text})), query);
  const rows = search([
    ['Other', 'digital'], ['Digital', ''], ['Commit', 'uses Git'], ['Git Footer', ''], ['Guided Git', ''], ['Git', ''],
    ['Absent', ''], ['Late', 'git'],
  ], 'git');
  const sections = list => catalogSections(list, {query: 'git'}).filter(group => group.count);
  assert.deepEqual(sections(rows).map(group => [group.title, group.preview.map(row => row.title)]), [
    ['4 tools named “git”', ['Git', 'Git Footer', 'Guided Git', 'Digital']],
    ['3 more mention “git”', ['Commit', 'Late', 'Other']],
  ]);
  assert.deepEqual(sections(rows.slice(0, 1)).map(group => group.title), ['1 tool named “git”']);
  assert.deepEqual(sections(rows.filter(row => row.title === 'Late')).map(group => group.title), ['1 tool mentions “git”']);
  assert.equal(findMatches([{title: 'DOCX', id: 'pi-extension-docx', name: '@firstpick/pi-extension-docx', search: 'pi-extension-docx'}], 'pi extension docx')[0].named, true);
  assert.equal(findMatches([{title: 'Notes', id: 'pi-skill-notes', name: '@firstpick/pi-skill-notes', search: 'pi-skill-notes'}], 'skill')[0].named, false,
    'the package type is no part of a tool’s name');
});

test('phones preview two tools per type but keep the whole ranking and every result', () => {
  const rows = Array.from({length: 16}, (_, id) => ({id, type: 'Skill', ranked: id < 7}));
  const view = options => catalogSections(rows, {phone: true, ...options}).filter(group => group.count)
    .map(group => [group.id, group.preview.length, group.showAll]);
  assert.deepEqual(view(), [['popular', 6, ''], ['Skill', 2, 'Show 8 more skills']]);
  assert.deepEqual(view({type: 'Skill'}), [['Skill', 6, 'Show 10 more skills']]);
  assert.deepEqual(view({query: 'x'}), [['mentioned', 6, 'Show 10 more results']]);
  assert.equal(catalogSections(rows.slice(0, 7), {type: 'Skill'})[3].showAll, 'Show 1 more skill');
});

test('publish only the maintained catalog, guides and explicit assets', async t => {
  const out = await build('test" data-extra="invalid');
  t.after(() => rmSync(out, {recursive: true, force: true}));
  const read = file => readFileSync(join(out, file), 'utf8');
  const home = read('index.html');
  assert.match(home, /name="google-site-verification" content="test&quot; data-extra=&quot;invalid"/);
  const all = JSON.parse(home.match(/<script type="application\/json" id="index">(.+?)<\/script>/s)[1]);
  const entries = all.filter(e => e.type !== 'Plugin');
  const ids = new Set(entries.map(e => e.id));
  const skipped = new Set(['pi-extension-gui-testing', 'pi-skill-performance-optimizer', 'pi-skill-refactoring-advisor',
    'pi-skill-tech-deep-dive', 'pi-skill-design-patterns']);
  const packages = readdirSync(join(import.meta.dirname, '..'))
    .filter(id => /^pi-(skill|package|extension)-/.test(id) && !skipped.has(id));
  assert.deepEqual(ids, new Set([...packages, 'agent-skills']));
  assert.equal(entries.length, ids.size);
  assert.deepEqual(cards(home).sort(), [...ids, ...roamIds].sort());
  assert.equal((home.match(/<article class="listing"/g) || []).length, all.length);
  const previews = readdirSync(join(out, 'images'));
  assert.deepEqual(previews.filter(file => file.endsWith('.svg')).sort(), Object.keys(examples).map(id => id + '.svg').sort());
  const roamPreviews = previews.filter(file => file.startsWith('pi-roam-'));
  assert.deepEqual(roamPreviews, roamIds.map(id => id + '.png').sort());
  assert.equal(previews.length - roamPreviews.length, ids.size - 1); // Web UI shares the featured image.
  assert.match(home, /<dialog class="lightbox" aria-labelledby="preview-title">/);
  for (const {id, name} of entries) {
    const item = listing(home, id);
    const file = id === 'pi-package-webui' ? 'web-ui.png' : 'images/' + id + (examples[id] ? '.svg' : '.png');
    const version = createHash('sha256').update(readFileSync(join(out, file))).digest('hex').slice(0, 12);
    const link = item.match(/<a class="art" href="([^"]+)" data-preview="[^"]+" aria-label="Enlarge [^"]+">\s*<img src="\1(#icon)?" alt="([^"]+)"/);
    assert.equal(link?.[1], file + '?v=' + version, id);
    assert.equal(link[2], examples[id] ? '#icon' : undefined, id);
    if (examples[id]) {
      const svg = read(file);
      assert.match(svg, /<view id="icon" viewBox=/, id);
      assert.match(svg, /ILLUSTRATED EXAMPLE/, id);
      assert.doesNotMatch(svg, /<script|<foreignObject|href=/i, id);
      const visible = [...svg.matchAll(/<text [^>]*>([^<]+)<\/text>/g)].map(m => m[1]).join(' ');
      for (const phrase of examples[id]) {
        const encoded = phrase.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
        assert.ok(visible.includes(encoded), id);
        assert.ok(link[3].includes(encoded), id);
      }
    }
    assert.match(item, new RegExp(`/tree/main/${id}"><svg.*</svg>Source</a>`), id);
    assert.doesNotMatch(item, /npmjs\.com|issues\/new/, id);
    assert.match(item, /<\/h3>\s*<div class="compatibility"><span class="kind">/, id);
    const shown = [...item.matchAll(/style="--name: (\d+)">[^<]+\/<\/span><span class="command-name">([^<]+)</g)];
    assert.equal(shown.length, cardCommands(item).length, id);
    for (const [, length, pkg] of shown) assert.equal(Number(length), pkg.length, id);
    if (shown.length) assert.equal('@firstpick/' + shown.at(-1)[2], name);
    assert.doesNotMatch(item, /<a [^>]*>(?:(?!<\/a>)[\s\S])*?<(?:a |button )/, id);
  }
  for (const [id, path] of [
    ['pi-skill-explainer-video', 'dev/videos/explainer-video-sample/sheet.png'],
    ['pi-package-qt-webui', 'pi-package-qt-webui/screenshots/session-settlement.png'],
    ['pi-extension-btw', 'pi-package-webui/images/compact/btw.png'],
    ['pi-extension-git-guided-workflow', 'pi-package-webui/images/compact/guided-git.png'],
  ]) {
    assert.deepEqual(readFileSync(join(out, 'images', id + '.png')), readFileSync(join(import.meta.dirname, '..', path)));
  }
  assert.match(listing(home, 'pi-extension-git-footer-status'), /src="images\/pi-extension-git-footer-status.png\?v=[a-f0-9]{12}"/);
  assert.match(listing(home, 'pi-package-webui'), /src="web-ui.png\?v=[a-f0-9]{12}"/);
  assert.deepEqual(cardCommands(listing(home, 'agent-skills')), ['npm install -D --ignore-scripts skills @firstpick/agent-skills']);
  assert.deepEqual(cardCommands(listing(home, 'pi-package-remote-webui')),
    ['pi install npm:@firstpick/pi-package-webui', 'pi install npm:@firstpick/pi-package-remote-webui']);
  for (const id of ['pi-skill-sailfishos', 'pi-skill-t3-environment-setup', 'pi-extension-model-research',
    'pi-package-writer', 'pi-extension-quickshell-wiki-local']) {
    const install = 'pi install npm:@firstpick/' + id;
    assert.deepEqual(cardCommands(listing(home, id)), [install], id);
    assert.ok(read('packages/' + id + '/index.html').includes(`<code>${install}</code>`), id);
  }
  const inline = home.match(/<style>(.*?)<\/style>/s)?.[1] ?? '';
  assert.match(inline, /details\[open\] \.show-all,\s*details:not\(\[open\]\) \.show-fewer\s*\{\s*display:\s*none/,
    'the active disclosure label must work without the external stylesheet');
  for (const type of ['Package', 'Extension', 'Skill']) {
    const section = home.split(`<section data-group="${type}"`)[1].split('</section>')[0];
    const expected = entries.filter(entry => entry.type === type).map(entry => entry.id);
    const [preview, extra] = section.split('<details');
    assert.deepEqual(cards(preview), expected.slice(0, 6));
    assert.deepEqual(cards(extra), expected.slice(6));
    const heading = preview.match(/<h2[^>]*>(.*?)<\/h2>/s)[1];
    assert.ok(heading.includes(`<span class="total">${expected.length}</span>`));
    if (expected.length > 6) {
      assert.ok(extra.startsWith('>'), 'disclosure available and closed without JavaScript');
      const summary = extra.match(/<summary>(.*?)<\/summary>/s)[1];
      assert.ok(summary.includes(`class="show-all">Show ${expected.length - 6} more ${type.toLowerCase()}`));
      assert.ok(summary.includes(`class="show-fewer">Show fewer ${type.toLowerCase()}s`));
    } else {
      assert.ok(extra.startsWith(' hidden>'));
    }
  }
  assert.deepEqual(readdirSync(out).sort(), ['agents', 'client.js', 'forge.svg', 'guides', 'images', 'index.html', 'install.sh', 'layers.svg', 'packages', 'pi-roam', 'sitemap.xml', 'style.css', 'web-ui.png']);
  assert.equal(read('install.sh'), readFileSync(join(import.meta.dirname, '..', 'install.sh'), 'utf8'));
  assert.ok(!/#find-what-you-need|\/home\/\w|\/Users\/\w|\/mnt\/\w/.test(home), 'Unexpected catalog footer or local path');

  const byId = id => entries.find(e => e.id === id);
  assert.match(byId('pi-package-webui').search, /\/webui-start/);
  assert.deepEqual(byId('pi-extension-docx').hosts, ['Pi', 'OMP']);
  assert.ok(!byId('pi-extension-safety-guard').hosts.includes('OMP'));
  assert.deepEqual(byId('agent-skills').hosts, agentGuides.map(([, name]) => name));
  assert.ok(read('packages/agent-skills/index.html').includes('/releases">Check GitHub Releases'));
  assert.ok(byId('pi-skill-frontend-design').hosts.includes('Codex'));
  assert.match(read('packages/pi-skill-frontend-design/index.html'), /portable copy in <a href="\.\.\/agent-skills\/index\.html">Firstpick Agent Skills<\/a>\. Native commands and interfaces still need their original host/);
  assert.match(read('packages/pi-package-themes-bundle/index.html'), /<code>pi install npm:@firstpick\/pi-themes-bundle<\/code>/);
  assert.match(read('guides/pi-in-a-browser/index.html'), /127\.0\.0\.1[\s\S]*Install in Pi[\s\S]*Try it in Pi/);
  assert.match(read('packages/pi-package-remote-webui/index.html'), /trusted network[\s\S]*Install in Pi/);
  assert.match(listing(home, 'pi-package-remote-webui'), /Setup &amp; safety[\s\S]*trusted network[\s\S]*<code>/);

  for (const id of ['architecture-review', 'code-quality', 'research-orchestration', 'performance-boost']) {
    assert.ok(!byId('pi-skill-' + id).hosts.includes('OMP'), id);
  }
  const frontend = read('packages/pi-skill-frontend-design/index.html');
  assert.match(frontend, /--show frontend-design</);
  assert.match(frontend, /--include '@firstpick\/agent-skills#frontend-design'/);
  assert.doesNotMatch(frontend, /--show architecture-review/);
  assert.match(read('packages/pi-package-webui/index.html'), /README.md#use-omp/);
  for (const entry of entries) {
    const detail = read('packages/' + entry.id + '/index.html');
    if (!entry.hosts.includes('OMP')) continue;
    assert.ok(listing(home, entry.id).includes('class="host-setup"'), entry.id);
    assert.equal(setupLink(entry.id, 'OMP'), `packages/${entry.id}/index.html#omp`);
    assert.equal(setupLink(entry.id, 'Pi'), null);
    const setup = detail.split('id="omp">')[1]?.split('</section>')[0];
    assert.ok(setup?.includes('Set up in OMP'), entry.id);
    assert.doesNotMatch(setup, /pi install npm:/);
    if (entry.type === 'Skill') {
      assert.ok(setup.includes(`omp plugin link &quot;$PWD/${entry.id}&quot;`), entry.id);
      const skill = setup.match(/omp read skill:\/\/([\w-]+)</)?.[1];
      assert.ok(skill && existsSync(join(import.meta.dirname, '..', entry.id, 'skills', skill, 'SKILL.md')), entry.id);
    }
  }
  assert.match(read('packages/pi-package-qt-webui/index.html'), /<dt>Last checked<\/dt><dd>0\.2\.7 on OMP 19\.2\.1</);
  assert.match(read('packages/pi-package-learnings/index.html'), /earlier OMP check covered prompt templates/);
  assert.match(read('packages/pi-package-remote-webui/index.html'), /TECHNICAL.md#omp-setup/);
  assert.equal(setupLink('pi-skill-unslop', 'Codex', 'codex'), 'packages/pi-skill-unslop/index.html#portable-codex');

  const sitemap = read('sitemap.xml');
  const pages = readdirSync(out, {recursive: true}).filter(f => f.endsWith('index.html'));
  assert.equal(pages.length, ids.size + roamIds.length + guides.length + agentGuides.length + 3);
  assert.equal((sitemap.match(/<loc>/g) || []).length, pages.length);
  const version = file => createHash('sha256').update(readFileSync(join(out, file))).digest('hex').slice(0, 12);
  const css = version('style.css');
  const js = version('client.js');
  for (const file of pages) {
    const html = read(file);
    const root = file === 'index.html' ? './' : ['agents/index.html', 'pi-roam/index.html'].includes(file.replaceAll('\\', '/')) ? '../' : '../../';
    assert.ok(html.includes(`href="${root}style.css?v=${css}"`), file);
    assert.ok(html.includes(`src="${root}client.js?v=${js}"`), file);
    const url = 'https://paf.firstpick.dev/' + file.replaceAll('\\', '/').replace(/index.html$/, '');
    assert.ok(sitemap.includes(`<loc>${url}</loc>`), file);
    assert.ok(html.includes(`rel="canonical" href="${url}"`), file);
    for (const [anchor, link, text] of html.matchAll(/<a [^>]*?href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
      const arrow = text.match(/[→↗↓↑]/)?.[0];
      if (!arrow) {
        assert.doesNotMatch(anchor, /class="(entry|nav-external|btn-secondary)"/, `${file}: no arrow → ${link}`);
        continue;
      }
      const expected = /^https?:/.test(link) ? ['↗'] : link.startsWith('#') ? ['↓', '↑'] : ['→'];
      assert.ok(expected.includes(arrow), `${file}: ${arrow} → ${link}`);
    }
    for (const [, link] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      if (link.startsWith('https://')) continue;
      const [resource, fragment] = link.split('#');
      const [path] = resource.split('?');
      const target = path ? resolve(dirname(join(out, file)), path) : join(out, file);
      assert.ok(target.startsWith(out) && existsSync(target), file + ' → ' + link);
      if (fragment?.startsWith('host=')) {
        assert.equal(target, join(out, 'index.html'));
        assert.ok(home.includes(`<option>${fragment.slice(5)}</option>`), file + ' → ' + link);
      } else if (fragment?.startsWith('q=')) {
        assert.ok(file === 'index.html' && suggestions.some(([term]) => fragment === 'q=' + encodeURIComponent(term)), link);
      } else if (fragment) {
        assert.ok(readFileSync(target, 'utf8').includes(`id="${fragment}"`), file + ' → ' + link);
      }
    }
  }
});

test('mark the current section in the header and link every section in the footer', async t => {
  const out = await build();
  t.after(() => rmSync(out, {recursive: true, force: true}));
  const read = path => readFileSync(join(out, path, 'index.html'), 'utf8');
  const total = catalog().length + roamIds.length;
  for (const [path, section, current] of [
    ['', 'Catalog', 'page'], ['packages/pi-package-webui', 'Catalog', 'true'], ['packages/agent-skills', 'Catalog', 'true'],
    ['guides/pi-in-a-browser', 'Guides', 'true'],
    ['pi-roam', 'Pi Roam', 'page'], ['packages/pi-roam-overview', 'Pi Roam', 'true'],
    ['agents', 'Other agents', 'page'], ['agents/codex', 'Other agents', 'true'],
  ]) {
    const html = read(path);
    const root = '../'.repeat(path.split('/').filter(Boolean).length) || './';
    const nav = html.split('aria-label="Main">')[1].split('</nav>')[0];
    const links = [...nav.matchAll(/<a href="([^"]+)"(?: aria-current="(\w+)")?>([^<]+)<\/a>/g)].map(m => [m[3], m[1], m[2]]);
    assert.deepEqual(links, [
      ['Catalog', 'index.html#catalog'], ['Guides', 'index.html#guides'],
      ['Pi Roam', 'pi-roam/index.html'], ['Other agents', 'agents/index.html'],
    ].map(([name, href]) => [name, root + href, name === section ? current : undefined]), path);
    assert.match(nav, /class="nav-external" href="https:\/\/github\.com\/[^"]+">GitHub/);

    const footer = html.split('<footer>')[1].split('</footer>')[0];
    assert.ok(footer.includes(`href="${root}index.html#catalog">All ${total} tools</a>`), path);
    for (const href of ['pi-roam/index.html', 'index.html#guides', 'agents/index.html', 'packages/agent-skills/index.html']) {
      assert.ok(footer.includes(`href="${root}${href}"`), path + ' → ' + href);
    }
  }
});

test('install the published bundle from a directory without a package.json', { skip: process.platform === 'win32' }, async t => {
  const out = await build();
  t.after(() => rmSync(out, {recursive: true, force: true}));
  const cwd = mkdtempSync(join(out, 'unrelated-'));
  const dataHome = join(out, 'user data');
  const installDir = join(dataHome, 'firstpick-agent-skills');
  const installer = readFileSync(join(out, 'install.sh'), 'utf8');
  writeFileSync(join(out, 'npm'), '#!/bin/sh\nprintf "%s\\n" "$@"\nexit "${TEST_NPM_STATUS:-0}"\n', {mode: 0o755});
  const env = {...process.env, PATH: out + delimiter + process.env.PATH, XDG_DATA_HOME: dataHome};
  const run = (input, testEnv = env) => spawnSync('/bin/sh', [], {cwd, input, env: testEnv, encoding: 'utf8', timeout: 5000});

  const interrupted = run(installer.slice(0, installer.lastIndexOf('\ninstall_forge_skills')));
  assert.equal(interrupted.status, 0, interrupted.stderr);
  assert.ok(!existsSync(dataHome));

  const installed = run(installer);
  assert.equal(installed.status, 0, installed.stderr);
  assert.deepEqual(installed.stdout.split('\n').slice(0, 7), [
    'install', '--global=false', '--prefix', installDir, '--ignore-scripts', 'skills', '@firstpick/agent-skills',
  ]);
  assert.ok(installed.stdout.includes(`Installed Firstpick Agent Skills in ${installDir}`));
  assert.deepEqual(readdirSync(cwd), []);

  const failed = run(installer, {...env, TEST_NPM_STATUS: '7'});
  assert.equal(failed.status, 7, failed.stderr);
  assert.doesNotMatch(failed.stdout, /Installed Firstpick Agent Skills/);
});

test('keep Pi first and link every portable skill to a single-agent setup and example', async t => {
  const out = await build();
  t.after(() => rmSync(out, {recursive: true, force: true}));
  const read = path => readFileSync(join(out, path, 'index.html'), 'utf8');
  const home = read('.');
  const bundle = read('packages/agent-skills');
  assert.match(listing(home, 'agent-skills'), /Choose one agent[\s\S]*npm install/);
  assert.match(bundle, /Other agents in this project[\s\S]*npm install/);
  const manifest = JSON.parse(readFileSync(join(import.meta.dirname, '../agent-skills/package.json'), 'utf8'));
  assert.equal(manifest.homepage, 'https://paf.firstpick.dev/packages/agent-skills/');
  const heroInstall = home.split('id="bundle-install-heading">')[1].split('</section>')[0];
  assert.ok(heroInstall.replace('<wbr>', '').includes('<code>curl -fsSL https://paf.firstpick.dev/install.sh | sh</code>'));
  assert.match(heroInstall, /Needs curl, sh, Node\.js and npm\. Downloads the skills without enabling them[^]*<code>/);
  assert.match(heroInstall, /href="packages\/agent-skills\/index\.html#install">Setup and ZIP download/);
  const install = bundle.split('id="install">')[1].split('</section>')[0];
  assert.equal(install.match(/enables none of them/g).length, 1);
  const options = install.split('<article').slice(1).map(part => part.split('</article>')[0].replaceAll('<wbr>', ''));
  assert.deepEqual(options.map(part => part.match(/<h3>(.+?)<\/h3>\s*<p>Needs /)?.[1]), ['For one project', 'For your user', 'Without npm']);
  assert.ok(options[0].includes('class="main-command"') && options[0].includes('<code>npm install -D --ignore-scripts skills @firstpick/agent-skills</code>'));
  assert.ok(options[1].includes('<code>curl -fsSL https://paf.firstpick.dev/install.sh | sh</code>') && !options[1].includes('main-command'));
  assert.match(options[2], /^ id="download">[^]*\/releases">Check GitHub Releases for a skills ZIP/);
  for (const fact of ['supported, patched Node.js release', 'setup instructions and limitations', 'matching SHA-256 file',
    'extract it outside your project', 'Review the skill and its scripts', '.grok/skills/', 'Check for an existing copy first']) {
    assert.ok(install.includes(fact), fact);
  }
  assert.match(bundle, /detail-layout wide-install"/);
  assert.match(home, /<h1>[^]*?Pi coding agent[^]*?Browse \d+ tools[^]*?<h2>Portable skills<\/h2>/);
  const entries = catalog();
  assert.deepEqual(Object.keys(portableExamples).sort(), entries.flatMap(entry => entry.skills).sort());
  for (const skill of Object.keys(portableArguments)) assert.ok(portableExamples[skill], skill);
  function checkWarning(html, folder) {
    const warning = html.split('class="safety-banner">')[1]?.split('</aside>')[0];
    assert.ok(warning?.includes('without enabling any skills'), folder);
    assert.ok(warning.includes(folder + '/') && warning.includes('.agents/skills/'), folder);
    assert.ok(html.indexOf(warning) < html.indexOf('<code>npm install -D --ignore-scripts skills @firstpick/agent-skills</code>'), folder);
  }
  function checkChoices(html, folder, skill) {
    const local = html.match(/<code>\(src=([^<]+)<\/code>/)?.[1];
    const shared = `npx --offline skills sync -a codex claude-code antigravity github-copilot cursor opencode cline kiro-cli qwen-code --include '@firstpick/agent-skills#${skill}' --symlink --no-remote --no-cleanup --no-gitignore --no-telemetry`;
    assert.ok(local?.startsWith(`node_modules/@firstpick/agent-skills/dist/skills/${skill} `), skill);
    assert.ok(local.includes('test -f package.json'), skill);
    assert.ok(local.includes(`test ! -L ${folder} `) && local.includes(`test ! -L ${folder}/${skill} `), skill);
    assert.ok(local.endsWith(`ln -s &quot;../../$src&quot; ${folder}/)`), skill);
    const preview = html.indexOf(`<code>${shared} --dry-run</code>`);
    const apply = html.indexOf(`<code>${shared} -y</code>`);
    assert.ok(html.indexOf(local) < preview && preview < apply, skill);
    assert.match(html.slice(preview, apply), /\.agents\/skills\/[\s\S]*\.claude\/skills\/[\s\S]*skills-lock\.json/);
  }
  // Numbered setup steps, with the folded part for other agents inside the step that links the skill.
  function checkSteps(html, titles, start) {
    const list = html.split('<ol class="setup-steps"').at(-1).split('</ol>')[0];
    assert.equal(list.match(/^[^>]* start="(\d)"/)?.[1], start);
    assert.deepEqual([...list.matchAll(/<li><h3>([^<]+)<\/h3>/g)].map(m => m[1]), titles);
    const share = list.split('<details class="share">')[1].split('</details>')[0];
    assert.match(share, /\(2 commands\)<\/summary>/);
    assert.equal(share.match(/skills sync -a/g).length, 2);
    assert.ok(!list.replace(share, '').includes('skills sync'));
    return share;
  }
  const matrix = read('agents');
  const header = matrix.split('class="matrix-head">')[1].split('</tr>')[0];
  assert.deepEqual([...header.matchAll(/<th scope="col">([^<]+)/g)].map(m => m[1]), ['Setup guide', 'Project folder', 'Agent finds the skill']);
  const aboveTable = matrix.split('<table')[0];
  assert.match(aboveTable, /one starter skill per agent on Linux[^]*for all 10 agents[^]*haven’t run a full task/);
  assert.ok(matrix.includes('#host=Pi') && matrix.includes('#host=OMP'));
  const featured = home.split('<section class="agent-links">')[1].split('</section>')[0];
  assert.equal((featured.match(/<a href=/g) || []).length, 6);
  for (const html of [featured, bundle]) assert.ok(html.includes('agents/index.html">All supported agents'));
  for (const [id, name, start, prefix, folder] of agentGuides) {
    assert.ok(manifest.keywords.includes(id + '-skills'));
    assert.equal(featured.includes(`agents/${id}/index.html`), ['codex', 'claude-code', 'antigravity', 'github-copilot', 'cursor'].includes(id));
    assert.ok(home.includes(`data-guide="${id}">${name}</option>`));
    const row = matrix.split(`href="${id}/index.html">${name} →`)[1].split('</tr>')[0];
    assert.ok(row.includes(folder + '/'));
    const checkedIn = {codex: 'Codex CLI', 'claude-code': 'Claude Code', antigravity: 'Antigravity CLI'}[id];
    assert.ok(row.includes(checkedIn ? `<td class="checked" data-label="Agent finds the skill"><span><span aria-hidden="true">✓ </span>Checked in ${checkedIn}</span></td>`
      : '<td class="" data-label="Agent finds the skill"><span>Not checked</span></td>'), id);
    const guide = read('agents/' + id);
    assert.ok(guide.includes('aria-label="Search skills"'));
    assert.match(guide, /<a [^>]+aria-describedby="about-writer-continuity">writer-continuity<\/a><p id="about-writer-continuity">[^<]*chronology[^<]*<\/p>/);
    const list = guide.split('id="skills">')[1].split('</section>')[0];
    assert.ok(guide.indexOf('<h2>Check your setup</h2>') < guide.indexOf('id="skills">'), id);
    const skillCount = entries.flatMap(entry => entry.skills).length;
    assert.equal(list.match(/<li /g).length, skillCount);
    assert.doesNotMatch(list, /<li [^>]*hidden|<p [^>]*>&quot;/);
    assert.ok(list.includes(`hidden>Show <span class="wide">${skillCount - 15}</span><span class="narrow">${skillCount - 8}</span> more skills<`));
    const crumbs = guide.split('class="crumb-row">')[1].split('</div>')[0];
    assert.deepEqual(crumbs.match(/<a [^>]+>[^<]+/g), ['<a class="back-link" href="../index.html">← All supported agents']);
    assert.ok(guide.includes(`Add portable skills to ${name} in four steps`));
    const titles = skill => [`Check ${skill} before you link it`, `Link it into ${name}`, `Try it in ${name}`];
    const share = checkSteps(guide, ['Download the bundle', ...titles(start)]);
    assert.equal(share.startsWith('<summary>Optional: also share'), id === 'grok', id);
    if (id === 'grok') assert.match(guide, /needs this link, even if you also share the skill/);
    if (id === 'cline') assert.match(guide, /Type <code>\/<\/code> and select the skill in chat/);
    const setup = guide.split('<h3>Link it into ')[1].split('<h3>Try it in ')[0];
    assert.doesNotMatch(setup, /\b\d+\.\d+\.\d+\b/, id);
    if (id === 'codex') assert.ok(guide.includes('Discovery verified in Codex CLI.'));
    if (id === 'claude-code') assert.ok(guide.includes('Discovery verified in Claude Code.'));
    if (id === 'antigravity') {
      assert.ok(matrix.includes('Antigravity CLI'));
      assert.ok(guide.includes('Discovery verified in Antigravity CLI. Workflow execution unverified.'));
      assert.match(setup, /Antigravity CLI reads both \.agent\/skills and \.agents\/skills/);
    }
    if (id === 'kiro-cli') assert.match(setup, /Kiro CLI reads .*?\.agents\/skills\/.*?Older releases need the dedicated link/);
    if (id === 'qwen-code') assert.match(guide, /Open the project in normal mode and check \/skills/);
    if (id === 'cursor') {
      assert.ok(guide.includes('Grok Build Agents Window (formerly Cursor)'));
      assert.ok(guide.includes('href="https://docs.grok.com/build/agents-window/skills"'));
    }
    if (id === 'grok') assert.ok(guide.includes('Grok Build CLI needs its own link'));
    checkWarning(guide, folder);
    checkChoices(guide, folder, start);
    assert.ok(guide.includes(`<h1>${name} skills</h1>`));
    assert.ok(guide.includes(`<code>${prefix}${start} `));
    for (const entry of entries) {
      const detail = read('packages/' + entry.id);
      assert.equal(detail.includes(`id="portable-${id}"`), entry.skills.length > 0, entry.id);
      if (entry.skills.length) {
        checkWarning(detail.split(`id="portable-${id}"`)[1].split('class="more-skills"')[0], folder);
        assert.ok(detail.includes(`<input type="radio" name="agent" value="portable-${id}"`), entry.id);
      }
      for (const skill of entry.skills) {
        const fragment = 'portable-' + id + (entry.skills.length > 1 ? '-' + skill : '');
        assert.ok(guide.includes(`packages/${entry.id}/index.html#${fragment}" aria-describedby="about-${skill}">${skill}</a>`), skill);
        const panel = detail.split(`id="${fragment}"`)[1].split(/id="portable-|class="more-skills"/)[0];
        if (id === 'claude-code' && skill === 'ship') {
          assert.match(panel, /reserves .*?ship/);
          assert.doesNotMatch(panel, /class="command"|setup-steps|--show ship|--include/);
          continue;
        }
        checkChoices(panel, folder, skill);
        if (entry.skills.length > 1) checkSteps(panel, titles(skill), '2');
        else checkSteps(panel, ['Download the bundle', ...titles(skill)]);
        assert.ok(panel.includes(`npx --offline firstpick-skills --show ${skill}</code>`), skill);
        assert.ok(panel.includes(`<code>${prefix}${skill} `), skill);
        if (skill === 'recommended') assert.ok(panel.includes('2, 3</code>'), id);
      }
    }
  }
});

test('show which version was checked in OMP and offer a request for an unchecked one', async t => {
  const out = await build();
  t.after(() => rmSync(out, {recursive: true, force: true}));
  let checked = 0, unchecked = 0;
  for (const {id, name, type, version, ompVersion, hosts} of catalog()) {
    const html = readFileSync(join(out, 'packages', id, 'index.html'), 'utf8');
    const form = html.match(/<form method="get"[\s\S]*?<\/form>/)?.[0];
    if (!ompVersion && type !== 'Skill') {
      assert.ok(!html.includes('id="omp"') && !form, id);
      continue;
    }
    if (ompVersion) {
      assert.ok(html.includes(`<dt>Last checked</dt><dd>${ompVersion} on OMP 19.2.1</dd>`), id);
    } else {
      assert.ok(html.includes('<h2>Not checked in OMP yet</h2>') && !hosts.includes('OMP'), id);
      assert.doesNotMatch(html, /omp plugin link|OMP setup and limits/, id);
    }
    if (version === ompVersion) {
      checked++;
      assert.doesNotMatch(html, /earlier OMP check covered prompt templates/, id);
      assert.ok(html.includes(`<dt>This page</dt><dd>${version}, checked</dd>`) && !form, id);
      continue;
    }
    unchecked++;
    assert.ok(html.includes(`<dt>This page</dt><dd>${version}, not checked yet</dd>`), id);
    assert.match(form, /^<form method="get" action="https:\/\/github\.com\/Firstp1ck\/pi-coding-agent-forge\/issues\/new" target="_blank"/, id);
    assert.deepEqual([...form.matchAll(/type="radio" name="title" value="([^"]+)"/g)].map(m => m[1]),
      [`OMP check request: ${name} ${version}`, `Works in OMP: ${name} ${version}`], id);
    const body = form.match(/<textarea name="body"[^>]*>([^<]*)<\/textarea>/)[1];
    // A bare @name in an issue notifies that GitHub account.
    assert.ok(body.startsWith(`Package: \`${name}\`\nVersion: ${version}\nOMP version:`), id);
    assert.match(form, /Don’t paste passwords[\s\S]*only after the maintainer has confirmed/, id);
  }
  assert.ok(checked && unchecked);
});

test('count a new OMP check of a merged skill, but not the one from before the merger', () => {
  const name = '@firstpick/pi-skill-architecture-review';
  const record = version => `## Package declarations\n| ${name} | ${version} | accepted-local-evidence |\n`;
  const old = ompSupport(record('0.1.6'));
  assert.deepEqual([old.accepted.get(name), old.beforeMerge.get(name)], [undefined, '0.1.6']);
  const fresh = ompSupport(record('0.2.2'));
  assert.deepEqual([fresh.accepted.get(name), fresh.beforeMerge.get(name)], ['0.2.2', undefined]);
});

test('end tool pages with two or three related tools that exist', async t => {
  const out = await build();
  t.after(() => rmSync(out, {recursive: true, force: true}));
  const ids = new Set([...catalog(), ...roamPlugins()].map(entry => entry.id));
  for (const [id, picks] of Object.entries(relatedTools)) {
    const targets = picks.map(([target]) => target);
    assert.ok(ids.has(id), id);
    assert.ok(picks.length === 2 || picks.length === 3, id);
    assert.ok(!targets.includes(id), id + ' points to itself');
    assert.equal(new Set(targets).size, targets.length, id + ' repeats a tool');
    for (const [target, reason] of picks) {
      assert.ok(ids.has(target), `${id} points to unknown ${target}`);
      assert.ok(reason?.trim(), `${id} gives no reason for ${target}`);
    }
  }
  for (const id of ids) {
    assert.ok(relatedTools[id], id + ' has no related tools');
    const section = readFileSync(join(out, 'packages', id, 'index.html'), 'utf8').split('class="related"')[1]?.split('</section>')[0];
    assert.deepEqual([...(section ?? '').matchAll(/href="\.\.\/([^/]+)\/index\.html"/g)].map(m => m[1]),
      relatedTools[id].map(([target]) => target), id);
  }
});

test('open each large screenshot from one link, with a dialog only where there is one', async t => {
  const out = await build();
  t.after(() => rmSync(out, {recursive: true, force: true}));
  let shots = 0;
  for (const file of readdirSync(out, {recursive: true}).filter(f => /^(packages|guides)\/.*index\.html$/.test(f.replaceAll('\\', '/')))) {
    const html = readFileSync(join(out, file), 'utf8');
    const frame = html.split('<figure class="preview-frame">')[1]?.split('</figure>')[0];
    assert.equal(html.includes('<dialog class="lightbox"'), Boolean(frame), file);
    if (!frame) continue;
    shots++;
    const [, href, title, label, src] = frame.match(/<a href="([^"]+)" data-preview="([^"]+)" aria-label="([^"]+)"><img class="preview" src="([^"]+)"/);
    assert.equal(href, src, file);
    assert.equal(label, `Enlarge ${title} screenshot`, file);
    assert.ok(existsSync(join(out, dirname(file), href.split('?')[0])), file);
    assert.doesNotMatch(frame, /<button/, file);
  }
  assert.ok(shots > roamIds.length);
  // The link only opens the dialog if the script looks for the same attribute.
  assert.ok(readFileSync(join(out, 'client.js'), 'utf8').includes("querySelectorAll('a[data-preview]')"));
});

test('each practical guide is reachable from its package and includes a verified first task', async t => {
  const out = await build();
  t.after(() => rmSync(out, {recursive: true, force: true}));
  const read = file => readFileSync(join(out, file, 'index.html'), 'utf8');
  const home = read('');
  const tasks = {
    'connect-from-a-phone': ['pi-package-remote-webui', '/remote close'],
    'question-a-plan': ['pi-extension-grill-me', '/grill-me'],
    'design-a-web-interface': ['pi-skill-frontend-design', '/skill:frontend-design'],
    'change-pi-colors': ['pi-package-themes-bundle', '/settings'],
  };
  assert.equal(new Set(guides.map(g => g.id)).size, guides.length);
  assert.equal((home.match(/class="guide-card"/g) || []).length, guides.length);
  for (const {id, pkg} of guides) {
    const path = 'guides/' + id;
    const html = read(path);
    assert.ok(home.includes(`class="guide-card" href="${path}/index.html"`));
    assert.ok(read('packages/' + pkg).includes(`href="../../${path}/index.html"`));
    assert.ok(html.includes(`href="../../packages/${pkg}/index.html"`));
    assert.match(html, /class="safety-banner">[^<]+<\/aside>[\s\S]*class="command"[\s\S]*class="guide-steps"/);
    if (tasks[id]) {
      assert.equal(pkg, tasks[id][0]);
      assert.ok(html.includes(tasks[id][1]));
    }
  }
  for (const id of Object.keys(tasks)) assert.ok(guides.some(g => g.id === id));
});

test('guide steps have titles and copy a command or prompt without its explanation', async t => {
  const hostile = {...guides[0], id: 'escaping', steps: [
    {title: '<b>Title</b>', body: ['<i>x</i> `<u>` **<s>** [y<z](#install)', {command: '/run <img src="x">'}, {prompt: 'Ask & <wait>'}]},
  ]};
  guides.push(hostile);
  t.after(() => guides.splice(guides.indexOf(hostile), 1));
  const out = await build();
  t.after(() => rmSync(out, {recursive: true, force: true}));
  const encode = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  for (const {id, steps} of guides) {
    const list = readFileSync(join(out, 'guides', id, 'index.html'), 'utf8').split('class="guide-steps">')[1].split('</ol>')[0];
    const items = list.split('<li>').slice(1);
    assert.equal(items.length, steps.length, id);
    steps.forEach(({title, body}, i) => {
      assert.ok(title && items[i].includes(`<h3>${encode(title)}</h3>`), id);
      const typed = body.filter(part => typeof part !== 'string');
      for (const part of typed) assert.match(Object.keys(part).join(), /^(command|prompt)$/, id);
      const shown = [...items[i].matchAll(/command-label">([^<]+)<\/span><code>([^<]*)<\/code><button/g)].map(m => [m[1], m[2]]);
      assert.deepEqual(shown, typed.map(part => part.command ? ['Type in Pi', encode(part.command)] : ['Ask Pi', encode(part.prompt)]), id);
      for (const {command} of typed) if (command) assert.match(command, /^\//, id);
    });
    assert.match(items[0], id === 'escaping' ? /./ : /<a href="#install">Install in Pi<\/a>/, id);
    assert.doesNotMatch(list.replace(/<code>.*?<\/code>/g, ''), /`|\*\*|\]\(/, id);
    if (id === 'escaping') {
      assert.ok(list.includes('<p>&lt;i&gt;x&lt;/i&gt; <code>&lt;u&gt;</code> <strong>&lt;s&gt;</strong> <a href="#install">y&lt;z</a></p>'));
    }
  }
});

test('suggest three other guides after each guide and reach every guide that way', async t => {
  const out = await build();
  t.after(() => rmSync(out, {recursive: true, force: true}));
  const reached = new Set();
  for (const {id, next} of guides) {
    assert.equal(new Set(next).size, 3, id);
    assert.ok(!next.includes(id), id);
    for (const other of next) {
      assert.ok(guides.some(guide => guide.id === other), `${id} → ${other}`);
      reached.add(other);
    }
    const nav = readFileSync(join(out, 'guides', id, 'index.html'), 'utf8').split('more-guides"')[1].split('</nav>')[0];
    assert.deepEqual([...nav.matchAll(/href="\.\.\/([\w-]+)\/index\.html"/g)].map(m => m[1]), next, id);
    assert.ok(nav.includes(`href="../../index.html#guides">All ${guides.length} guides `), id);
  }
  assert.deepEqual([...reached].sort(), guides.map(guide => guide.id).sort());
});

test('rank weekly npm totals by exact catalog name, separating zero from missing', async t => {
  const requested = [];
  const out = await build('', async (url, options) => {
    requested.push(url);
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.redirect, 'error');
    const row = (name, weekly) => ({package: {name}, downloads: {weekly}});
    return Response.json({time: '2026-12-19T23:45:50.843Z', objects: [
      row('@firstpick/pi-utils', 70000), row('@other/pi-extension-docx', 9000),
      {package: {name: '@firstpick/pi-extension-docx', publisher: {username: 'test<user>'}, date: '2026-12-06T18:30:00Z'},
        downloads: {weekly: 1245, monthly: 6123}},
      {package: {name: '@firstpick/pi-package-webui', date: 'invalid'}, downloads: {weekly: 8, monthly: -1}},
      {package: {name: '@firstpick/agent-skills', date: '2026-12-18T23:55:00Z'}, downloads: {weekly: 8}},
      row('@firstpick/pi-extension-grill-me', 0),
      row('@firstpick/pi-extension-notes', -4), row('@firstpick/pi-extension-brave-search', '70000'),
    ]});
  });
  t.after(() => rmSync(out, {recursive: true, force: true}));
  const html = readFileSync(join(out, 'index.html'), 'utf8');
  const ids = cards(html);
  assert.deepEqual(requested, ['https://registry.npmjs.org/-/v1/search?text=%40firstpick&size=250']);
  assert.ok(!ids.includes('pi-utils'));
  assert.match(html, /Data for 4 of /);
  assert.deepEqual(ids.slice(0, 4), ['pi-extension-docx', 'agent-skills', 'pi-package-webui', 'pi-extension-grill-me']);
  const highlights = html.split('<section data-group="popular"')[1].split('</section>')[0];
  assert.deepEqual(cards(highlights), ids.slice(0, 4));
  assert.equal(new Set(ids).size, ids.length);
  assert.match(html, /Most downloaded on npm/);
  assert.ok(!highlights.includes('class="total"'), 'the highlights have no count badge');
  assert.match(highlights, /Most downloaded on npm<\/span>\s*<\/h2>\s*<p class="ranking">Weekly totals as of 19 Dec 2026 UTC · Data for 4 of /);
  const docx = listing(html, 'pi-extension-docx');
  assert.doesNotMatch(docx, /test&lt;user|6,123/);
  assert.match(docx, /datetime="2026-12-06".*13d ago/);
  assert.match(listing(html, 'agent-skills'), /&lt;1d ago/);
  assert.doesNotMatch(listing(html, 'pi-package-webui'), /<time/);
  assert.doesNotMatch(html, /class="specimen-badge"/, 'partial data cannot establish the overall rank');
  assert.match(docx, />1,245<\/strong> downloads \/ wk/);
  assert.match(listing(html, 'pi-extension-grill-me'), />0<\/strong> downloads \/ wk</);
  assert.match(html, /Downloads unavailable/);
  assert.doesNotMatch(html, /70,000|9,000/);
});

test('show New instead of zero downloads for a release of the last 30 days', async t => {
  const row = (id, weekly, date) => ({package: {name: '@firstpick/' + id, date, version: '1.0.0'}, downloads: {weekly}});
  const out = await build('', async () => Response.json({time: '2026-12-31T12:00:00Z', objects: [
    row('pi-extension-docx', 0, '2026-12-01T12:00:00Z'), row('pi-extension-notes', 0, '2026-11-30T12:00:00Z'),
    row('pi-extension-btw', 1, '2026-12-30T12:00:00Z'), row('pi-extension-grill-me', 0),
    row('pi-extension-workbook', undefined, '2026-12-30T12:00:00Z'), row('pi-roam-usage', 0, '2026-12-31T06:00:00Z'),
  ]}));
  t.after(() => rmSync(out, {recursive: true, force: true}));
  const home = readFileSync(join(out, 'index.html'), 'utf8');
  const views = id => [listing(home, id), readFileSync(join(out, 'packages', id, 'index.html'), 'utf8').split('class="detail-hero">')[1].split('class="wrap detail-body')[0]];
  for (const [id, age] of [['pi-extension-docx', '30d ago'], ['pi-roam-usage', '&lt;1d ago']]) {
    for (const html of views(id)) {
      assert.match(html, />New<\/strong>/, id);
      assert.equal(html.split(age + '</time>').length, 2, id);
      assert.doesNotMatch(html, />0<|>0 weekly/, id);
    }
  }
  for (const id of ['pi-extension-notes', 'pi-extension-grill-me']) {
    const [card, page] = views(id);
    assert.match(card, />0<\/strong> downloads \/ wk/, id);
    assert.match(page, />0 weekly npm downloads/, id);
  }
  for (const html of views('pi-extension-btw')) assert.doesNotMatch(html, />New</);
  const [card, page] = views('pi-extension-workbook');
  assert.match(card, /Downloads unavailable/);
  assert.doesNotMatch(card + page, />New</);
});

test('the Web UI preview reflects the actual weekly ranking, independently of monthly counts', async t => {
  const out = await build('', async () => {
    return Response.json({time: '2026-12-19T23:45:50Z', objects: catalog().map(({name}) => ({
      package: {name}, downloads: {weekly: name === '@firstpick/agent-skills' ? 5 : 1, monthly: 0},
    }))});
  });
  t.after(() => rmSync(out, {recursive: true, force: true}));
  const html = readFileSync(join(out, 'index.html'), 'utf8');
  assert.match(html, /#2 in catalog · 1 npm download\/wk/);
});

test('a public npm outage retains the catalog without claiming a ranking', async t => {
  const out = await build('', async () => { throw new Error('offline'); });
  t.after(() => rmSync(out, {recursive: true, force: true}));
  const html = readFileSync(join(out, 'index.html'), 'utf8');
  assert.match(html, /npm downloads unavailable/);
  assert.doesNotMatch(html, /Most downloaded on npm|class="downloads"/);
  assert.match(html, /class="entry" href="packages\/pi-package-webui\//);
});

test('link the latest complete skills download across unrelated releases', async t => {
  const file = 'firstpick-agent-skills-0.1.4.zip';
  const release = (tag_name, names) => ({tag_name, assets: names.map(name => ({name, state: 'uploaded'}))});
  const out = await build('', undefined, async () => Response.json([
    release('2026.12.22.1', []), release('2026.12.21.1', [file]),
    release('2026.12.20.1', [file, file + '.sha256']),
  ]));
  t.after(() => rmSync(out, {recursive: true, force: true}));
  const html = readFileSync(join(out, 'packages/agent-skills/index.html'), 'utf8');
  const url = 'https://github.com/Firstp1ck/pi-coding-agent-forge/releases/download/2026.12.20.1/' + file;
  assert.ok(html.includes('href="' + url + '"'));
  assert.ok(html.includes('href="' + url + '.sha256"'));
});

test('list the Pi Roam plugins in the catalog and on their own page, and give each one a page', async t => {
  const out = await build();
  t.after(() => rmSync(out, {recursive: true, force: true}));
  const read = file => readFileSync(join(out, file), 'utf8');
  const home = read('index.html');
  assert.equal(roamIds.length, 12);
  assert.doesNotMatch(home, /roam-card|roam-install/);
  const group = home.split('<section data-group="Plugin" id="pi-roam"')[1].split('</section>')[0];
  assert.deepEqual(cards(group).sort(), [...roamIds].sort());
  // Counted, searchable and filtered by type or host, but never with the terminal agent's install command.
  const entries = JSON.parse(home.match(/id="index">(.+?)<\/script>/s)[1]);
  const plugins = entries.filter(entry => entry.type === 'Plugin');
  assert.deepEqual(plugins.map(entry => entry.id).sort(), [...roamIds].sort());
  assert.ok(plugins.every(entry => entry.hosts.join() === 'Pi Roam' && entry.search.includes(entry.title)));
  assert.match(plugins.find(entry => entry.id === 'pi-roam-message-actions').search, /worktree/);
  for (const type of ['Extension', 'Skill', 'Package', 'Plugin']) {
    const count = entries.filter(entry => entry.type === type).length;
    assert.ok(home.includes(`<i class="${type}" aria-hidden="true"></i><span class="type-name">${type}s</span> <b>${count}</b>`), type);
  }
  for (const [term] of suggestions) {
    assert.ok(findMatches(entries, term)[0]?.named, 'nothing is named ' + term);
  }
  assert.ok(home.includes(`Browse ${entries.length} tools`));
  assert.match(home, /name="type" value="Plugin"/);
  assert.ok(home.includes('<option>Pi Roam</option>'));
  for (const id of roamIds) {
    const {title} = JSON.parse(readFileSync(join(import.meta.dirname, '..', id, 'plugin.json'), 'utf8'));
    const item = listing(group, id);
    assert.ok(item.includes(`src="images/${id}.png?v=`), id);
    assert.ok(item.includes(`href="packages/${id}/index.html#install">Install from source`), id);

    const page = read(`packages/${id}/index.html`);
    assert.ok(page.includes(`<h1>${title} <small>for Pi Roam</small></h1>`), id);
    const path = page.split('aria-label="Breadcrumb">')[1].split('</nav>')[0];
    assert.match(path, /href="\.\.\/\.\.\/index\.html#catalog">Catalog<[\s\S]*href="\.\.\/\.\.\/pi-roam\/index\.html">Pi Roam plugins</, id);
    assert.ok(path.includes(`<li aria-current="page">${title}</li>`), id);
    assert.doesNotMatch(page, /class="back-link"/, id);
    const warning = page.split('class="safety-card">')[1].split('</section>')[0];
    assert.match(warning, /<p>[^<]*access to all data in that Pi/, id);
    assert.match(warning, new RegExp(`/blob/main/${id}/README\\.md">setup guide [\\s\\S]*/tree/main/${id}">source `), id);
    assert.ok(page.includes(`src="../../images/${id}.png?v=`), id);
    assert.ok(page.split('class="cap-list">')[1].split('</ul>')[0].match(/<li>[^<]+<\/li>/g).length >= 3, id);
    for (const doc of ['README', 'TECHNICAL']) {
      assert.ok(page.includes(`/blob/main/${id}/${doc}.md"`), id);
      assert.ok(existsSync(join(import.meta.dirname, '..', id, doc + '.md')), id);
    }
    for (const html of [item, page]) assert.ok(!html.includes('pi install npm:') && !html.includes('npmjs.com/package/@firstpick'), id);
  }
  const actions = home.split('class="hero-actions">')[1].split('</div>')[0];
  assert.match(actions, /<a class="btn-secondary" href="pi-roam\/index\.html">Pi Roam plugins/);
  const overview = read('pi-roam/index.html');
  assert.deepEqual([...overview.matchAll(/class="entry" href="\.\.\/packages\/([^/]+)\//g)].map(m => m[1]).sort(), [...roamIds].sort());
  for (const id of roamIds) assert.ok(listing(overview, id).includes(`src="../images/${id}.png?v=`), id);
  assert.match(overview, /class="grid plugin-grid"/);
  assert.doesNotMatch(home, /plugin-grid/);
  assert.ok(overview.includes('<dialog class="lightbox"'));
});

test('classify the notes of the current catalog', () => {
  const tools = new Map([...catalog(), ...roamPlugins()].map(tool => [tool.id, tool]));
  const outdated = [];
  const missing = [...tools.values()].filter(({id, notes}) => splitNotes(notes).length > 1 && !noteHeadings[id]).map(tool => tool.id);
  assert.deepEqual(missing, [], 'Classify the notes of these tools in site/notes.mjs');
  assert.deepEqual(Object.keys(noteHeadings).filter(id => !tools.has(id)), [], 'Remove these entries from site/notes.mjs');
  for (const id of Object.keys(noteHeadings)) {
    const {notes} = tools.get(id);
    if (!groupNotes(id, notes).fits) {
      outdated.push(`${id}: ${splitNotes(notes).length} notes, fingerprint ${fingerprint(notes)}`);
      continue;
    }
    const {open, folded} = groupNotes(id, notes);
    // The Web UI page opens with the caution of its guide instead.
    if (folded.length && id !== 'pi-package-webui') assert.ok(open.length, id + ' folds every warning');
    for (const {heading} of folded) assert.match(heading, /^\S+( \S+){1,4}$/, id);
  }
  assert.deepEqual(outdated, [], 'Read these notes again, then update their headings and fingerprint in site/notes.mjs');
});

test('show every note open in the warning when its headings may not fit', () => {
  const notes = 'Uses your credentials.\n\n• Deletes files.\n• Writes in English.';
  const all = ['Uses your credentials.', 'Deletes files.', 'Writes in English.'];
  const folded = {open: [], folded: all.map(text => ({heading: 'Some heading', text})), tips: []};
  const headings = [fingerprint(notes), 'Some heading', 'Some heading', 'Some heading'];
  assert.deepEqual(groupNotes('tool', notes, headings), {fits: true, ...folded});
  const open = {fits: false, open: all, folded: [], tips: []};
  assert.deepEqual(groupNotes('tool-without-headings', notes), open);
  assert.deepEqual(groupNotes('tool', notes, headings.slice(0, 3)), open);
  for (const blank of ['', '  ', undefined]) {
    assert.deepEqual(groupNotes('tool', notes, [...headings.slice(0, 3), blank]), open);
  }
  assert.deepEqual(groupNotes('tool', notes.replace('English', 'German'), headings).folded, []);
});

test('keep each note on its tool page, beside one main install command', async t => {
  const name = id => '@firstpick/' + id;
  const out = await build('', async () => Response.json({time: '2026-12-31T12:00:00Z', objects: [
    {package: {name: name('pi-skill-unslop'), version: '0.1.6'}, downloads: {weekly: 12}},
    {package: {name: name('pi-roam-cite'), version: '0.1.1'}},
  ]}));
  t.after(() => rmSync(out, {recursive: true, force: true}));
  const read = id => readFileSync(join(out, 'packages', id, 'index.html'), 'utf8');
  const encode = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  for (const {id, name: pkg, notes, type} of [...catalog(), ...roamPlugins()]) {
    const html = read(id);
    const warning = html.split('class="safety-card">')[1]?.split('</section>')[0] ?? '';
    const {open, folded, tips} = groupNotes(id, notes);
    for (const text of open) assert.ok(warning.includes(`<p class="note">${encode(text)}</p>`), id);
    for (const {heading, text} of folded) {
      assert.ok(warning.replace(/>\s+</g, '><').includes(`<details><summary>${heading}</summary><p>${encode(text)}</p></details>`), id);
    }
    for (const text of tips) {
      assert.ok(!warning.includes(encode(text)), id);
      assert.ok(html.split('<h2>Good to know</h2>')[1].split('</section>')[0].includes(`<li>${encode(text)}</li>`), id);
    }
    const install = html.split('id="install">')[1].split('</section>')[0];
    assert.equal(html.split('class="main-command"').length, 2, id);
    assert.match(install.split('class="main-command">')[1], type === 'Plugin' ? /^<div class="command"><code>pi-roam plugin install / : new RegExp(`^<div class="command"><code>[^<]*${pkg}<`), id);
    const order = ['class="safety-card"', 'id="install"', 'class="detail-main"', 'class="detail-rail"', '<h2>Documentation</h2>'].map(part => html.indexOf(part));
    assert.deepEqual(order.slice(warning ? 0 : 1), order.slice(warning ? 0 : 1).toSorted((a, b) => a - b), id);
    assert.ok(order[1] > 0, id);
    assert.ok(html.includes(`/issues/new?title=${encodeURIComponent(pkg + ': ')}">Report a problem`), id);
    const facts = html.split('class="meta-strip">')[1].split('</div>')[0];
    assert.ok(facts.includes(`</i>${type}</span>`) && facts.includes(pkg), id);
    const skills = type === 'Plugin' ? 0 : html.match(/<details id="portable-codex/g)?.length ?? 0;
    assert.equal(/class="compat-line agent-names"><a href="#portable">Portable skills? ↓<\/a> for /.test(facts), skills > 0, id);
    if (skills || id === 'agent-skills') assert.ok(facts.includes(agentGuides.map(([, agent]) => agent).join(' · ')), id);
    assert.equal(facts.includes(`href="https://www.npmjs.com/package/${pkg}"`), type !== 'Plugin' || id === 'pi-roam-cite', id);
  }
  assert.doesNotMatch(read('pi-skill-html-report'), /safety-card/);
  assert.match(read('pi-extension-safety-guard'), /detail-layout long-warning"/);
  assert.match(read('pi-extension-stats'), /detail-layout"/);
  assert.match(read('pi-package-webui'), /Before you start<\/h2>\s*<p class="note">Keep the default local address/);
  for (const {id} of guides) {
    const guide = readFileSync(join(out, 'guides', id, 'index.html'), 'utf8');
    assert.doesNotMatch(guide, /class="tool-page"/, id);
  }
});

test('offer an npm command for a Pi Roam plugin only after the registry confirms a release', async t => {
  const name = id => '@firstpick/' + id;
  const hosts = new Map(roamPlugins().map(plugin => [plugin.id, plugin.host]));
  async function roam(fetcher) {
    const out = await build('', fetcher);
    t.after(() => rmSync(out, {recursive: true, force: true}));
    const home = readFileSync(join(out, 'index.html'), 'utf8');
    return id => ({
      card: listing(home, id),
      install: readFileSync(join(out, 'packages', id, 'index.html'), 'utf8').split('id="install">')[1].split('</section>')[0],
    });
  }
  const registry = packages => async () => Response.json({time: '2026-12-29T12:00:00Z', objects: packages.map(pkg => ({package: pkg}))});
  function checkUnconfirmed({card, install}, id) {
    assert.deepEqual(cardCommands(card), [], id);
    for (const html of [card, install]) {
      assert.ok(!html.includes('npmjs.com/package/' + name(id)), id);
      assert.ok(!html.includes('npm:' + name(id)), id);
    }
    assert.match(card, /#install">Install from source/, id);
    assert.ok(install.includes(`Pi Roam ${hosts.get(id)} or a later 1.x`), id);
    assert.match(install, /haven’t confirmed an npm release[\s\S]*<code>git clone https:\/\/github\.com\/Firstp1ck\/pi-coding-agent-forge\.git/, id);
    assert.ok(install.includes(`<code>pi-roam plugin install &quot;$PWD/${id}&quot;</code>`), id);
  }
  function checkReleased({card, install}, id) {
    const command = 'pi-roam plugin install npm:' + name(id);
    assert.deepEqual(cardCommands(card), [command], id);
    assert.ok(install.includes(`<code>${command}</code>`), id);
    assert.doesNotMatch(card + install, /git clone|from source|haven’t confirmed/, id);
  }

  // Offline, unreachable, without a row, and with rows that prove no usable release.
  const [first, second, third, fourth, fifth] = roamIds;
  for (const fetcher of [
    undefined,
    async () => { throw new Error('offline'); },
    async () => new Response('', {status: 503}),
    registry([]),
    registry([{name: name(first)}, {name: name(second), version: '0.0.0'}, {name: name(third), version: '1.0.0-rc.1'},
      {name: '@other/' + fourth, version: '1.0.0'}, {name: name(fifth) + '-x', version: '1.0.0'}]),
  ]) {
    const plugin = await roam(fetcher);
    for (const id of roamIds) checkUnconfirmed(plugin(id), id);
  }

  // One release, without download counts, changes that plugin only.
  const mixed = await roam(registry([{name: name('pi-roam-cite'), version: '0.1.1'}]));
  for (const id of roamIds) (id === 'pi-roam-cite' ? checkReleased : checkUnconfirmed)(mixed(id), id);

  const all = await roam(registry(roamIds.map(id => ({name: name(id), version: '1.0.0'}))));
  for (const id of roamIds) checkReleased(all(id), id);
});
