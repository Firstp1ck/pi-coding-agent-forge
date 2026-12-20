import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { source } from '../agent-skills/catalog.mjs';
import { catalog } from './catalog.mjs';
import { catalogSections } from './client.js';
import { downloadRanking } from './downloads.mjs';
import { guides } from './guides.mjs';

const repo = 'https://github.com/Firstp1ck/pi-coding-agent-forge';
const origin = 'https://firstp1ck.github.io/pi-coding-agent-forge/';
const bundle = 'agent-skills';
const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const arrow = '<span class="arrow" aria-hidden="true">↗</span>';

function page(path, title, description, content, verification, assets) {
  const root = path ? '../../' : './';
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>${escape(title)} · Pi Coding Agent Forge</title>
<meta name="description" content="${escape(description)}">
<link rel="canonical" href="${origin}${path}">
${!path && verification ? `<meta name="google-site-verification" content="${escape(verification)}">` : ''}
${path ? '' : '<style>details[open] .show-all, details:not([open]) .show-fewer { display: none }</style>'}
<link rel="stylesheet" href="${root}${assets.style}">
<link rel="icon" href="${root}forge.svg">
<script src="${root}${assets.client}" defer></script>
</head><body>
<a class="skip" href="#main">Skip to content</a>
<header><nav class="wrap" aria-label="Main">
<a class="brand" href="${root}index.html"><img src="${root}forge.svg" alt="" width="38" height="38">Pi Forge</a>
<a href="${root}index.html#catalog">Catalog</a><a href="${root}index.html#guides">Guides</a>
<a href="${repo}">GitHub ${arrow}</a>
</nav></header>
<main id="main">${content}</main>
<footer class="wrap"><a href="${root}index.html">Pi Coding Agent Forge</a>
<a href="${repo}/blob/main/omp.md">OMP compatibility ${arrow}</a>
<a href="${repo}/issues">Report an issue ${arrow}</a></footer>
</body></html>`;
}

function filters(name, label, choices) {
  return `<fieldset><legend>${label}</legend>${['All', ...choices].map((choice, i) =>
    `<label><input type="radio" name="${name}" value="${i ? choice : ''}" ${i ? '' : 'checked'}><span>${choice}</span></label>`
  ).join('')}</fieldset>`;
}

function home(entries, ranking) {
  let summary = '';
  if (ranking) {
    const {counts, date} = ranking;
    const count = entry => counts.get(entry.name) ?? -1;
    entries = [...entries].sort((a, b) => count(b) - count(a) || a.name.localeCompare(b.name, 'en'));
    summary = `<p class="ranking"><strong id="order">npm downloads</strong> · Weekly totals as of ${date} UTC${counts.size === entries.length ? '' : ' · Data for ' + counts.size + ' of ' + entries.length + ' packages'}</p>`;
  } else if (ranking === null) {
    summary = '<p class="ranking">npm downloads unavailable</p>';
  }
  function downloads(entry) {
    if (!ranking) return '';
    const count = ranking.counts.get(entry.name);
    const label = count === undefined ? 'Downloads unavailable' :
      count.toLocaleString('en-US') + (count === 1 ? ' download' : ' downloads');
    return `<span class="downloads">${label}</span>`;
  }
  function card(e) {
    return `<a class="entry" href="packages/${e.id}/index.html" id="card-${e.id}">
        <div class="kind"><i class="${e.type}" aria-hidden="true"></i>${e.type}${arrow}</div>
        <h3>${escape(e.title)}</h3><p>${escape(e.description)}</p>
        <div class="support"><span>${e.hosts.filter(h => h === 'Pi' || h === 'OMP').join(' · ')}${e.skills.length ? ' · Portable skills' : e.id === bundle ? 'Portable skills' : ''}</span>${downloads(e)}</div>
      </a>`;
  }
  entries = entries.map(entry => ({...entry, ranked: ranking?.counts.has(entry.name)}));
  const index = entries.map(({title, id, name, type, hosts, search, ranked}) => ({title, id, name, type, hosts, search, ranked}));
  const sections = catalogSections(entries).map(group => `
    <section data-group="${group.id}" aria-labelledby="title-${group.id}"${group.count ? '' : ' hidden'}>
      <h2 class="section-title" id="title-${group.id}">
        <span class="group-name">${group.title}</span>${group.id === 'popular' ? '' : ` <span class="total">${group.count}</span>`}
      </h2>
      <div class="grid">${group.preview.map(card).join('')}</div>
      <details${group.extra.length ? '' : ' hidden'}>
        <summary><span class="show-all">${group.showAll}</span><span class="show-fewer">${group.showFewer}</span></summary>
        <div class="grid">${group.extra.map(card).join('')}</div>
      </details>
    </section>`).join('');
  return `<div class="mast"><div class="wrap">
    <h1>Tools for your<br>coding agent<span>.</span></h1>
    <p>Find Pi extensions, skills and packages by task.<br>See what works in OMP, Codex, Claude Code and Antigravity.</p>
    <img src="layers.svg" alt="">
  </div></div>
  <div class="wrap" id="catalog">
    <form id="filters" role="search" hidden>
      <label class="search">
        <svg viewBox="0 0 24 24" width="25" height="25" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M15 15l7 7"/></svg>
        <input type="search" aria-label="Search packages and documentation" placeholder="Search packages or tasks…" name="q" autocomplete="off">
      </label>
      ${filters('type', 'Type', ['Extension', 'Skill', 'Package'])}
      ${filters('host', 'Agent', ['Pi', 'OMP', 'Codex', 'Claude Code', 'Antigravity'])}
    </form>
    <noscript>Browse the full catalog below. Enable JavaScript for search and filters.</noscript>
    <div class="results"><div><p role="status" id="count">${entries.length} results</p>${summary}</div><button id="reset" hidden>Clear search and filters</button></div>
    ${sections}
    <p id="empty" hidden>Try fewer words or clear the filters to browse all packages.</p>
    <section id="guides"><h2>Practical guides</h2>
      ${guides.map(g => `<a href="guides/${g.id}/index.html">${escape(g.title)}${arrow}</a>`).join('')}
    </section>
  </div><script type="application/json" id="index">${JSON.stringify(index).replaceAll('<', '\\u003c')}</script>`;
}

function command(text) {
  return `<div class="command"><code>${escape(text)}</code><button type="button" hidden>Copy</button></div>
    <div class="feedback" role="status"></div>`;
}

function skillCommands(skill) {
  return command('npx --offline firstpick-skills --show ' + skill) +
    command("npx --offline skills sync -a codex claude-code antigravity --include '@firstpick/agent-skills#" + skill + "' --no-remote --no-cleanup -y");
}

function portableSetup(skills) {
  return `<h2 id="portable">Use with Codex, Claude Code or Antigravity</h2>
    <p>In a trusted project with a package.json, install the bundle once. Inspect a skill and its scripts before enabling it. Skills use your agent’s permissions.</p>
    ${command('npm install -D --ignore-scripts skills @firstpick/agent-skills')}
    <p>Keep the include filter and remove any agents you don’t use from the sync command. Restart your agent after syncing.</p>
    ${skills.map(skill => `<details${skills.length === 1 ? ' open' : ''}><summary>${escape(skill)}</summary>${skillCommands(skill)}</details>`).join('')}`;
}

function setup(entry) {
  const isBundle = entry.id === bundle;
  const url = `${repo}/blob/main/${entry.id}/README.md`;
  return `<h2>${isBundle ? 'Install in a project' : 'Install in Pi'}</h2>
    <p>Use a <a href="${repo}/blob/main/TECHNICAL.md#compatibility">supported, patched Node.js release</a>${isBundle ? ' and a project with a package.json' : ''}.
    Read the <a href="${url}">setup instructions and limitations ${arrow}</a> before running commands.
    ${!entry.commands.length ? 'The package guide describes npm installation after publication.' : ''}</p>
    ${entry.commands.map(command).join('')}
    ${isBundle ? `<h2>Enable one skill</h2><p>Read the instructions and review any scripts before enabling a skill. Keep the filter to avoid enabling every skill in the project.</p>
      ${skillCommands('architecture-review')}
      <p>Restart your agent in the project and ask Architecture Review to trace one design decision.</p>` : ''}
  `;
}

function detail(entry) {
  const {title, description, name, id, notes, features, hosts, skills} = entry;
  const guide = guides.find(g => g.pkg === id);
  const docs = `${repo}/blob/main/${id}/`;
  return `<article class="wrap">
    <a href="../../index.html#catalog">← Catalog</a>
    <h1>${escape(title)}</h1><p class="intro">${escape(description)}</p>
    <code>${escape(name)}</code>
    <p>${id === bundle ? hosts.join(' · ') : 'Pi'}${hosts.includes('OMP') ? ` · <a href="${docs}README.md${['pi-package-webui', 'pi-package-qt-webui'].includes(id) ? '#use-omp' : ''}">OMP setup and limits ${arrow}</a> (local compatibility evidence)` : ''}</p>
    ${skills.length ? `<aside><strong>Codex, Claude Code and Antigravity</strong>
      <p>Only these workflows are portable through <a href="../agent-skills/index.html">Firstpick Agent Skills</a>. Native commands and interfaces still need their original host.</p>
      <a href="#portable">Set up ${skills.length === 1 ? escape(skills[0]) : 'a portable workflow'} ↓</a></aside>` : ''}
    ${features.length ? `<h2>${entry.type === 'Skill' ? 'Helpful when' : 'What you can do'}</h2>
      <ul>${features.map(f => `<li>${escape(f)}</li>`).join('')}</ul>` : ''}
    ${guide ? `<a class="guide-link" href="../../guides/${guide.id}/index.html">Guide · ${escape(guide.title)} →</a>` : ''}
    ${notes || guide ? `<h2>Before you start</h2>${guide && (!notes || id === 'pi-package-webui') ? `<p>${escape(guide.caution)}</p>` : ''}
      ${notes ? `<p class="notes">${escape(notes)}</p>` : ''}` : ''}
    ${setup(entry)}
    ${skills.length ? portableSetup(skills) : ''}
    <h2>Documentation</h2><p><a href="${docs}README.md">Full usage guide ${arrow}</a> · <a href="${docs}TECHNICAL.md">Technical reference ${arrow}</a></p>
    ${id === 'pi-package-webui' ? screenshot : ''}
  </article>`;
}

const screenshot = '<img class="preview" src="../../web-ui.png" alt="Pi Web UI showing project threads, a conversation and changed files in the Inspector" loading="lazy">';

function tutorial(guide, entry) {
  return `<article class="wrap">
    <a href="../../index.html#guides">← All guides</a>
    <h1>${escape(guide.title)}</h1><p class="intro">${escape(guide.intro)}</p>
    <aside>${escape(guide.caution)}</aside>
    <p><a href="../../packages/${entry.id}/index.html">Check ${escape(entry.title)} requirements →</a></p>
    ${setup(entry)}
    <h2>Try it in Pi</h2>
    <ol>${guide.steps.map(s => `<li>${escape(s)}</li>`).join('')}</ol>
    ${entry.id === 'pi-package-webui' ? screenshot : ''}
  </article>`;
}

export async function build(verification = '', fetcher) {
  const entries = catalog();
  const ranking = fetcher ? await downloadRanking(entries, fetcher) : undefined;
  const out = mkdtempSync(join(tmpdir(), 'forge-pages-'));
  function versionedAsset(file) {
    const bytes = readFileSync(join(import.meta.dirname, file));
    writeFileSync(join(out, file), bytes);
    const version = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
    return `${file}?v=${version}`;
  }
  const assets = {style: versionedAsset('style.css'), client: versionedAsset('client.js')};
  const paths = [];
  function emit(path, title, description, body) {
    mkdirSync(join(out, path), {recursive: true});
    writeFileSync(join(out, path, 'index.html'), page(path, title, description, body, verification, assets));
    paths.push(path);
  }
  emit('', 'Extensions, skills and packages', 'Search Pi coding agent extensions, skills and packages by task. Find install commands and check agent compatibility.', home(entries, ranking));
  for (const entry of entries) {
    emit(`packages/${entry.id}/`, entry.title, entry.description, detail(entry));
  }
  for (const guide of guides) {
    emit(`guides/${guide.id}/`, guide.title, guide.intro, tutorial(guide, entries.find(e => e.id === guide.pkg)));
  }
  for (const file of ['forge.svg', 'layers.svg']) {
    copyFileSync(join(import.meta.dirname, file), join(out, file));
  }
  writeFileSync(join(out, 'web-ui.png'), source('pi-package-webui/images/compact/main-window.png'));
  writeFileSync(join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map(path => `  <url><loc>${origin}${path}</loc></url>`).join('\n')}
</urlset>\n`);
  return out;
}

if (import.meta.main) {
  const fetcher = process.argv.includes('--with-downloads') ? fetch : undefined;
  console.log(await build(process.env.GOOGLE_SITE_VERIFICATION, fetcher));
}
