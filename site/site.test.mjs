import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { build } from './build.mjs';

test('publish only the maintained catalog, guides and explicit assets', t => {
  const out = build('test" data-extra="invalid');
  t.after(() => rmSync(out, {recursive: true, force: true}));
  const read = file => readFileSync(join(out, file), 'utf8');
  const home = read('index.html');
  assert.match(home, /name="google-site-verification" content="test&quot; data-extra=&quot;invalid"/);
  const entries = JSON.parse(home.match(/<script type="application\/json" id="index">(.+?)<\/script>/s)[1]);
  const ids = new Set(entries.map(e => e.id));
  const skipped = new Set(['pi-extension-gui-testing', 'pi-skill-performance-optimizer', 'pi-skill-refactoring-advisor',
    'pi-skill-tech-deep-dive', 'pi-skill-design-patterns']);
  const packages = readdirSync(join(import.meta.dirname, '..'))
    .filter(id => /^pi-(skill|package|extension)-/.test(id) && !skipped.has(id));
  assert.deepEqual(ids, new Set([...packages, 'agent-skills']));
  assert.equal(entries.length, ids.size);
  assert.deepEqual(readdirSync(out).sort(), ['client.js', 'forge.svg', 'guides', 'index.html', 'layers.svg', 'packages', 'sitemap.xml', 'style.css', 'web-ui.png']);
  assert.ok(!/#find-what-you-need|\/home\/firstpick\/|\/mnt\/SSD_/.test(home), 'Unexpected catalog footer or local path');

  const byId = id => entries.find(e => e.id === id);
  assert.match(byId('pi-package-webui').search, /\/webui-start/);
  assert.deepEqual(byId('pi-extension-docx').hosts, ['Pi', 'OMP']);
  assert.ok(!byId('pi-extension-safety-guard').hosts.includes('OMP'));
  assert.deepEqual(byId('agent-skills').hosts, ['Codex', 'Claude Code', 'Antigravity']);
  assert.ok(byId('pi-skill-frontend-design').hosts.includes('Codex'));
  assert.match(read('packages/pi-skill-frontend-design/index.html'), /Only these workflows are portable/);
  assert.match(read('packages/pi-package-themes-bundle/index.html'), /<code>pi install npm:@firstpick\/pi-themes-bundle<\/code>/);
  assert.doesNotMatch(read('packages/pi-skill-sailfishos/index.html'), /pi install npm:/);
  assert.match(read('guides/pi-in-a-browser/index.html'), /127\.0\.0\.1/);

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
    if (entry.hosts.includes('OMP')) assert.ok(detail.includes('OMP setup'), entry.id);
  }

  const sitemap = read('sitemap.xml');
  const pages = readdirSync(out, {recursive: true}).filter(f => f.endsWith('index.html'));
  assert.equal(pages.length, ids.size + 5);
  assert.equal((sitemap.match(/<loc>/g) || []).length, pages.length);
  for (const file of pages) {
    const html = read(file);
    const url = 'https://firstp1ck.github.io/pi-coding-agent-forge/' + file.replaceAll('\\', '/').replace(/index.html$/, '');
    assert.ok(sitemap.includes(`<loc>${url}</loc>`), file);
    assert.ok(html.includes(`rel="canonical" href="${url}"`), file);
    for (const [, link] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      if (link.startsWith('https://')) continue;
      const [path, fragment] = link.split('#');
      const target = path ? resolve(dirname(join(out, file)), path) : join(out, file);
      assert.ok(target.startsWith(out) && existsSync(target), file + ' → ' + link);
      if (fragment) assert.ok(readFileSync(target, 'utf8').includes(`id="${fragment}"`), file + ' → ' + link);
    }
  }
});
