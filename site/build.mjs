import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { source } from '../agent-skills/catalog.mjs';
import { emitArtwork, glyph, packageIcon } from './artwork.mjs';
import { catalog } from './catalog.mjs';
import { catalogSections } from './client.js';
import { downloadRanking, publishedVersions, registrySnapshot, skillsDownload } from './downloads.mjs';
import { guides } from './guides.mjs';
import { agents, installBundle, invocation, linkSkill, syncSkill } from './agents.mjs';
import { portableArguments, portableExamples } from './portable-examples.mjs';
import { roamPlugins } from './roam.mjs';

const repo = 'https://github.com/Firstp1ck/pi-coding-agent-forge';
const origin = 'https://paf.firstpick.dev/';
const installer = 'install.sh';
const bundle = 'agent-skills';
const webUI = 'pi-package-webui';
const previewAlt = 'Pi Web UI showing project threads, a conversation and changed files in the Inspector';
const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const arrow = '<span class="arrow" aria-hidden="true">↗</span>';

function page(path, title, description, content, verification, assets) {
  const root = '../'.repeat(path.split('/').filter(Boolean).length) || './';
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
<link rel="icon" href="${root}${assets.logo}">
<script src="${root}${assets.client}" defer></script>
</head><body>
<a class="skip" href="#main">Skip to content</a>
<header><nav class="wrap" aria-label="Main">
<a class="brand" href="${root}index.html"><img src="${root}${assets.logo}" alt="" width="34" height="34">Pi Forge</a>
<a href="${root}index.html#catalog">Catalog</a><a href="${root}index.html#guides">Guides</a><a href="${root}index.html#pi-roam">Pi Roam</a>
<a class="nav-external" href="${repo}">GitHub ${arrow}</a>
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

function specimenBar(badge, title = '127.0.0.1:31415') {
  return `<div class="specimen-bar">
    <span class="window-dots" aria-hidden="true"><i></i><i></i><i></i></span>
    <span class="specimen-title">${title}</span>
    ${badge ? `<span class="specimen-badge">${escape(badge)}</span>` : ''}
  </div>`;
}

function hero(entries, plugins, ranking, assets) {
  const featured = entries.find(e => e.id === webUI);
  const guide = guides.find(g => g.pkg === webUI);
  const count = featured && ranking?.counts.get(featured.name);
  let badge = '';
  const ranked = [...entries, ...plugins.filter(plugin => plugin.npm)];
  if (count !== undefined && ranking.counts.size === ranked.length) {
    const higher = ranked.filter(e => ranking.counts.get(e.name) > count);
    badge = `#${higher.length + 1} in catalog · ${count.toLocaleString('en-US')} npm ${count === 1 ? 'download' : 'downloads'}/wk`;
  }
  const items = [...entries, ...plugins];
  const inventory = [['Package', 'pkg'], ['Extension', 'ext'], ['Skill', 'skill'], ['Plugin', 'roam']].map(([type, key]) => {
    const total = items.filter(e => e.type === type).length;
    return `<span><i class="dot-${key}" aria-hidden="true"></i>${total} ${type.toLowerCase()}${total === 1 ? '' : 's'}</span>`;
  });
  return `<div class="mast">
    <div class="wrap">
      <div class="mast-copy">
        <img class="mast-blueprint" src="./${assets.layers}" alt="">
        <h1>Tools for your<br>Pi coding agent<span>.</span></h1>
        <p class="lead">Find Pi extensions, skills and packages by task.<br>Check OMP or portable skill setup, then copy the install command.</p>
        <div class="hero-actions">
          <a class="btn-primary" href="#catalog">Browse ${items.length} tools <span aria-hidden="true">↓</span></a>
          ${guide ? `<a class="btn-secondary" href="guides/${guide.id}/index.html">${escape(guide.title)} <span aria-hidden="true">→</span></a>` : ''}
        </div>
        <p class="hero-roam">Using Pi Roam in the browser? <a href="#pi-roam">See ${plugins.length} plugins for it <span aria-hidden="true">↓</span></a></p>
        <section class="hero-install" aria-labelledby="bundle-install-heading">
          <h2 id="bundle-install-heading">Install the portable skills bundle</h2>
          <p>Run from any directory with <code>curl</code>, <code>sh</code>, Node.js and npm. The installer downloads the skills for your user without enabling them.</p>
          ${command(`curl -fsSL ${origin}${installer} | sh`)}
          <a href="packages/${bundle}/index.html#install">Setup and ZIP download <span aria-hidden="true">→</span></a>
        </section>
        <div class="hero-inventory">${inventory.join('')}<span>${guides.length} guides</span></div>
        ${agentLinks('')}
      </div>
      ${featured ? `<div class="hero-specimen">
        ${specimenBar(badge)}
        <a class="specimen-shot" href="packages/${featured.id}/index.html">
          <img src="./${assets.preview}" alt="${previewAlt}">
          <span class="specimen-shot-cap"><span>${escape(featured.title)}</span><span>Inspect package →</span></span>
        </a>
        ${featured.commands.length ? `<div class="specimen-foot">
          <a href="packages/${featured.id}/index.html">Check setup and local access before installing</a>
          ${featured.commands.map(command).join('')}</div>` : ''}
      </div>` : ''}
    </div>
  </div>`;
}

function guideCard(guide) {
  const icons = {
    'pi-in-a-browser': '<rect x="3" y="4" width="18" height="15" rx="2"/><path d="M3 9h18M8 6.5h.01M11 6.5h.01"/>',
    'save-a-fix': '<path d="M5 4h11l3 3v13H5zM9 4v5h6V4M9 15h6"/>',
    'search-the-web': '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4.2-4.2M7.5 11h7M11 7.5a5.2 5.2 0 0 1 0 7"/>',
    'edit-word-documents': '<path d="M6 3h9l4 4v14H6zM15 3v4h4M9 12h6M9 16h4"/>',
    'connect-from-a-phone': '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>',
    'question-a-plan': '<path d="M8 18H3V4h18v14h-8l-5 4zM9.5 9a2.5 2.5 0 1 1 4 2L12 12v.5M12 15h.01"/>',
    'design-a-web-interface': '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11M13 13h4M13 16h2"/>',
  };
  return `<a class="guide-card" href="guides/${guide.id}/index.html">
    <div class="guide-card-top">
      <span class="guide-icon">${icons[guide.id] ? `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[guide.id]}</svg>` : packageIcon(guide.pkg)}</span>${arrow}
    </div>
    <span class="guide-card-title">${escape(guide.title)}</span>
    <span class="guide-card-desc">${escape(guide.intro)}</span>
  </a>`;
}

function roamCard(plugin) {
  const {id, name, title, description, icon, note, image, npm} = plugin;
  return `<article class="roam-card${image ? ' has-shot' : ''}" id="${id}">
    ${image ? `<div class="roam-window">
      ${specimenBar('', '127.0.0.1:8799')}
      <a class="art roam-shot" href="${image.src}" data-preview="${escape(title)}" aria-label="Enlarge ${escape(title)} preview">
        <img src="${image.src}" alt="${escape(image.alt)}" loading="lazy">
        <span class="zoom" aria-hidden="true">${glyph('zoom')}</span>
      </a>
    </div>` : ''}
    <div class="roam-body">
      <h3><span class="roam-icon">${glyph(icon)}</span>${escape(title)}</h3>
      <p>${escape(description)}</p>
      <p class="roam-note">${escape(note)}</p>
      <div class="roam-links">
        <a class="roam-setup" href="${repo}/blob/main/${id}/README.md">Set up ${escape(title)} ${arrow}</a>
        <a href="${repo}/tree/main/${id}">${glyph('repo')}${id}</a>
        ${npm ? `<a href="https://www.npmjs.com/package/${name}">${glyph('npm')}npm ${npm}</a>` : ''}
      </div>
      ${npm ? command('pi-roam plugin install npm:' + name) : ''}
    </div>
  </article>`;
}

function roamInstall(plugins) {
  const pending = plugins.filter(plugin => !plugin.npm);
  const host = plugins.map(plugin => plugin.host).sort((a, b) => a.localeCompare(b, 'en', {numeric: true})).at(-1);
  const start = `<li>Start Pi Roam ${host} or a later 1.x version. You need to be an owner of that Pi to add plugins.</li>`;
  const caution = `<p class="roam-caution">A plugin’s server code runs on your machine with access to all data in that Pi. Read the setup guide and the source before you install.</p>`;
  if (!pending.length) {
    return `<section class="roam-install" id="roam-install" aria-labelledby="roam-install-heading">
      <div><h3 id="roam-install-heading">Install from npm</h3>
        ${caution}</div>
      <ol class="guide-steps">${start}
        <li><div>Run the command on the plugin’s card, or open <strong>Plugins → Add plugin</strong> in Pi Roam and enter <code>npm:&lt;package&gt;</code>.</div></li>
        <li><div>Check that <strong>Plugins</strong> in Pi Roam shows it as loaded.</div></li></ol>
    </section>`;
  }
  const [example] = pending;
  const some = pending.length < plugins.length;
  return `<section class="roam-install" id="roam-install" aria-labelledby="roam-install-heading">
    <div><h3 id="roam-install-heading">Install from source</h3>
    <p>${some ? `We haven’t confirmed an npm release of ${new Intl.ListFormat('en-GB').format(pending.map(plugin => escape(plugin.title)))} yet. The other cards show their npm command.`
      : 'We haven’t confirmed an npm release of these plugins yet, so install them from the Forge repository.'}</p>
    ${caution}
    <p>Use one source per plugin. Before you switch to an npm release later, remove the folder source in <strong>Plugins</strong>.</p></div>
    <ol class="guide-steps">${start}
      <li><div>On the machine that runs Pi Roam, clone the Forge. Keep the folder, because Pi Roam loads the plugin from there.
        ${command(`git clone ${repo}.git && cd pi-coding-agent-forge`)}</div></li>
      <li><div>Install one plugin by its folder. This example installs ${escape(example.title)}. For another plugin, use the folder name on its card.
        ${command(`pi-roam plugin install "$PWD/${example.id}"`)}</div></li>
      <li><div>Check that <strong>Plugins</strong> in Pi Roam shows it as loaded. You can also add the folder there with <strong>Add plugin</strong>.</div></li>
    </ol>
  </section>`;
}

function roamSection(plugins) {
  const pending = plugins.some(plugin => !plugin.npm);
  return `<section class="roam" id="pi-roam" aria-labelledby="pi-roam-heading"><div class="wrap">
    <div class="roam-head">
      <div>
        <h2 id="pi-roam-heading">Plugins for Pi Roam</h2>
        <p><a href="https://www.npmjs.com/package/@earendil-works/pi-roam">Pi Roam</a> runs as a server on your machine, and you work in it from a browser. It is separate from the Pi terminal agent and from Pi Web UI. These ${plugins.length} plugins load only in Pi Roam, not in Pi or OMP.</p>
      </div>
      <dl class="roam-commands">
        <div><dt>Pi terminal agent</dt><dd><code>pi install npm:&lt;package&gt;</code></dd></div>
        <div class="current"><dt>Pi Roam</dt><dd><code>pi-roam plugin install npm:&lt;package&gt;</code></dd></div>
        ${pending ? '<div class="when"><dt>Before an npm release</dt><dd><a href="#roam-install">Install from source <span aria-hidden="true">↓</span></a></dd></div>' : ''}
      </dl>
    </div>
    <div class="roam-grid">${plugins.map(roamCard).join('')}</div>
    ${roamInstall(plugins)}
  </div></section>`;
}

function home(packages, plugins, ranking, assets) {
  let entries = [...packages, ...plugins];
  // Counts exist only for released packages, so an unreleased plugin is not missing data.
  const released = packages.length + plugins.filter(plugin => plugin.npm).length;
  let summary = '';
  if (ranking) {
    const {counts, date} = ranking;
    const count = entry => counts.get(entry.name) ?? -1;
    entries = [...entries].sort((a, b) => count(b) - count(a) || a.name.localeCompare(b.name, 'en'));
    summary = `<p class="ranking"><strong id="order">npm downloads</strong> · Weekly totals as of ${date} UTC${counts.size === released ? '' : ' · Data for ' + counts.size + ' of ' + released + ' packages'}</p>`;
  } else if (ranking === null) {
    summary = '<p class="ranking">npm downloads unavailable</p>';
  }
  function card(e) {
    // A plugin's full card, with its warning and source instructions, is further down this page.
    const plugin = e.type === 'Plugin';
    const href = plugin ? '#' + e.id : `packages/${e.id}/index.html`;
    const meta = ranking?.metadata.get(e.name);
    const weekly = ranking?.counts.get(e.name);
    const total = weekly === undefined ? 'Downloads unavailable' :
      `<strong>${weekly.toLocaleString('en-US')}</strong> ${weekly === 1 ? 'download' : 'downloads'} / wk`;
    const monthly = meta?.monthly;
    const age = meta?.release;
    const image = plugin ? e.image : e.id === webUI ? {src: assets.preview, alt: previewAlt} : assets.artwork.get(e.id);
    const hosts = e.hosts.filter(host => ['Pi', 'OMP', 'Pi Roam'].includes(host));
    const commands = plugin ? e.npm ? ['pi-roam plugin install npm:' + e.name] : [] : e.commands;
    if (e.skills?.length) hosts.push(`<a href="${href}#portable">Portable skills</a>`);
    if (e.id === bundle) hosts.push('Portable skills');
    const report = `${repo}/issues/new?title=${encodeURIComponent(e.name + ': ')}`;
    const art = image
      ? `<a class="art" href="${image.src}" data-preview="${escape(e.title)}" aria-label="Enlarge ${escape(e.title)} ${image.illustrated ? 'illustrated example' : 'preview'}">
          <img src="${image.src}${image.illustrated ? '#icon' : ''}" alt="${escape(image.alt)}" loading="lazy">
          <span class="zoom" aria-hidden="true">${glyph('zoom')}</span>
        </a>`
      : `<div class="art" aria-hidden="true">${plugin ? glyph(e.icon) : packageIcon(e.id)}</div>`;
    return `<article class="listing" data-type="${e.type}" id="card-${e.id}">
      <div class="thumbnail">
        ${art}
        ${ranking ? `<span class="downloads">${total}</span>` : ''}
      </div>
      <div class="listing-body">
        <h3><a class="entry" href="${href}" title="${escape(e.name)}">${escape(e.title)}${plugin ? '<span class="arrow" aria-hidden="true">↓</span>' : arrow}</a></h3>
        <p class="description">${escape(e.description)}</p>
        <div class="metadata">
          <span>${escape(meta?.publisher || e.name.split('/')[0])}</span>
          ${monthly === undefined ? '' : `<span title="Monthly npm downloads">${monthly.toLocaleString('en-US')}/mo</span>`}
          ${age ? `<time datetime="${age.date}" title="Published ${age.date} UTC">${age.days ? age.days + 'd ago' : '&lt;1d ago'}</time>` : ''}
        </div>
        <div class="compatibility"><span class="kind">${e.type}</span> ${hosts.join(' · ')}</div>
        <div class="resources">
          ${plugin && !e.npm ? '' : `<a href="https://www.npmjs.com/package/${e.name}">${glyph('npm')}npm</a>`}
          <a href="${repo}/tree/main/${e.id}">${glyph('repo')}repo</a>
          <a href="${report}">${glyph('flag')}report</a>
          ${plugin || commands.length ? `<a class="requirements" href="${href}">Setup &amp; safety</a>` : ''}
        </div>
        ${e.id === 'pi-package-remote-webui' ? '<p class="install-note">Use Web UI 0.11.6 or later in the 0.x series and Node.js 22.19+ on a trusted network. Keep the QR code and PIN private.</p>' : ''}
        ${e.id === bundle ? '<p class="install-note">Downloads the bundle only. Choose one agent or share a skill in the setup guide.</p>' : ''}
        ${e.skills?.length || e.id === bundle || e.ompVersion ? '<a class="host-setup" hidden></a>' : ''}
        <div class="quick-install">${commands.length ? commands.map(command).join('') : plugin ? '<a href="#roam-install">Install from source ↓</a>' : `<a href="${href}">Check installation requirements →</a>`}</div>
      </div>
    </article>`;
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
  return `${hero(packages, plugins, ranking, assets)}
  <div class="wrap" id="catalog">
    <form id="filters" role="search" hidden>
      <label class="search">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M15 15l7 7"/></svg>
        <input type="search" aria-label="Search packages and documentation" aria-keyshortcuts="/" placeholder="Search packages or tasks…" name="q" autocomplete="off">
        <kbd class="kbd" aria-hidden="true">/</kbd>
        <span class="dock-count" id="dock-count" aria-hidden="true">${entries.length} results</span>
      </label>
      <div class="filter-controls">
        ${filters('type', 'Type', ['Extension', 'Skill', 'Package', 'Plugin'])}
        <label class="host-choice">Agent
          <select name="host"><option value="">All agents</option><option>Pi</option><option>OMP</option><option>Pi Roam</option>
            ${agents.map(agent => `<option data-guide="${agent.id}">${agent.name}</option>`).join('')}
          </select>
        </label>
        <a id="agent-guide" href="agents/index.html" hidden>All supported agents →</a>
      </div>
    </form>
    <noscript>Browse the full catalog below. Enable JavaScript for search and filters.</noscript>
    <div class="results"><div><p role="status" id="count">${entries.length} results</p>${summary}</div><button id="reset" hidden>Clear search and filters</button></div>
    ${sections}
    <p id="empty" hidden>Try fewer words or clear the filters to browse everything.</p>
    <section id="guides" aria-labelledby="guides-heading">
      <h2 id="guides-heading">Practical guides</h2>
      <p class="guides-sub">Pick a task to walk through setup, safety checks and a first run in Pi.</p>
      <div class="guides-grid">${guides.map(guideCard).join('')}</div>
    </section>
  </div>
  ${roamSection(plugins)}
  <dialog class="lightbox" aria-labelledby="preview-title">
    <form method="dialog">
      <h2 id="preview-title"></h2>
      <a target="_blank" rel="noopener">Full size ${arrow}</a>
      <button aria-label="Close preview" autofocus>×</button>
    </form>
    <img alt="">
    <p role="status"></p>
  </dialog>
  <script type="application/json" id="index">${JSON.stringify(index).replaceAll('<', '\\u003c')}</script>`;
}

function command(text) {
  return `<div class="command"><code>${escape(text)}</code><button type="button" hidden>Copy</button></div>
    <div class="feedback" role="status"></div>`;
}

function agentLinks(root) {
  return `<section class="agent-links">
    <h2>Portable skills</h2>
    <a href="${root}agents/index.html">All supported agents →</a>
    <div>${agents.slice(0, 5).map(agent => `<a href="${root}agents/${agent.id}/index.html">${agent.name}</a>`).join('')}</div>
  </section>`;
}

function compatibilityPage() {
  return `<article>
    <div class="detail-hero"><div class="wrap">
      <div class="crumb-row"><a class="back-link" href="../index.html#catalog">← Pi catalog</a></div>
      <h1>Agent compatibility</h1>
      <p class="intro">Use Pi for native extensions and packages. If you want a portable skill in another coding agent, pick it below to see which folder it reads and how to try a starter skill.</p>
    </div></div>
    <div class="wrap detail-body compatibility-page">
      <div class="native-links">
        <a href="../index.html#host=Pi"><strong>Pi coding agent →</strong><span>Browse extensions, skills and packages</span></a>
        <a href="../index.html#host=OMP"><strong>Oh My Pi →</strong><span>See OMP setup steps and tested versions</span></a>
      </div>
      <h2>Portable skills</h2>
      <p>Installation checks where the files went. Client discovery checks whether the agent listed the skill. A workflow test runs it on a task.</p>
      <table class="agent-matrix" aria-label="Portable skill compatibility">
        <thead><tr class="matrix-head"><th scope="col">Setup guide</th><th scope="col">Project folder</th><th scope="col">Installation</th><th scope="col">Client discovery</th><th scope="col">Workflow test</th></tr></thead>
        <tbody>${agents.map(agent => `<tr class="matrix-row">
          <th scope="row"><a href="${agent.id}/index.html">${agent.name} →</a></th><td><code>${agent.folder}/</code></td>
          <td class="checked" data-label="Installation">Verified</td>
          <td class="${agent.discovery ? 'checked' : ''}" data-label="Client discovery">${agent.discovery ? 'Verified' : 'Unverified'}</td>
          <td data-label="Workflow test">Unverified</td>
        </tr>`).join('')}</tbody>
      </table>
      <p>Each starter installed on Linux. Codex CLI, Claude Code and Antigravity CLI listed skills in earlier checks. We haven't verified discovery in the other clients or run the workflows. <a href="${repo}/blob/main/agent-skills/TECHNICAL.md#agent-specific-links">Folders and limitations ${arrow}</a></p>
      <p>Other tools may read the same folders. Use the Cursor guide for the Grok Build Agents Window, and keep in mind that Grok Build CLI still needs its own project link even when you share skills. <a href="../packages/agent-skills/index.html#download">Install from a ZIP →</a></p>
    </div>
  </article>`;
}

function sharingWarning(agent) {
  return `<aside class="safety-banner">
    <strong>${agent.needsProjectLink ? 'Grok Build CLI needs its own link.' : 'Choose where to link the skill.'}</strong>
    <p><code>npm install</code> downloads the bundle for this project without enabling any skills.
    ${agent.needsProjectLink ? 'Link the skill in <code>.grok/skills/</code> for the Terminal UI. Shared sync adds <code>.agents/skills/</code> and <code>.claude/skills/</code> for other agents.' :
      `Link in <code>${agent.folder}/</code> for ${agent.name} or sync to <code>.agents/skills/</code> and <code>.claude/skills/</code> for shared setup.`}</p>
    <p>Other agents can discover skills in these folders. Check for the same skill in your agent’s project and user folders before adding a link.</p>
  </aside>`;
}

function projectSetup() {
  return `<p>Use Node.js 22.20 or newer and npm. Run the setup commands in the root of a trusted project with a <code>package.json</code>. Install the bundle once per project.</p>
    ${command(installBundle)}
    <p>Keep the project dependencies installed. The links point to the bundle in <code>node_modules</code>. If your workspace installs it in a parent folder, <a href="../../packages/agent-skills/index.html#download">use the ZIP</a>.</p>`;
}

function trySkill(agent, skill) {
  if (agent.id === 'claude-code' && skill === 'ship') {
    return `<p>Claude Code reserves <code>/ship</code> when its built-in workflow is available.
      That command can commit and push changes. To draft release notes, use
      <a href="#portable-claude-code-release-new">release-new</a> instead.
      <a href="https://code.claude.com/docs/en/skills#resolve-skills-that-share-a-name">How Claude Code handles duplicate names ${arrow}</a></p>`;
  }
  const args = portableArguments[skill];
  return `<h3>Inspect ${escape(skill)}</h3>
    <p>Review the skill and its helper scripts in <code>node_modules/@firstpick/agent-skills/dist/skills/${escape(skill)}/</code>. Skills can change files or use paid services with your agent’s permissions.</p>
    ${command('npx --offline firstpick-skills --show ' + skill)}
    <h3>Link in the ${agent.name} folder</h3>
    <p>${escape(agent.support)} Run this in a POSIX shell on a filesystem that supports symbolic links.</p>
    ${command(linkSkill(agent, skill))}
    <p>If the command stops, check for the bundle in this project’s <code>node_modules</code>, symbolic links in the destination path, or an existing skill. Inspect any existing copy before choosing which one to keep.</p>
    <h3>${agent.needsProjectLink ? 'Optional · share with other agents' : 'Or share with other agents'}</h3>
    <p>${agent.needsProjectLink ? 'Keep the Grok link above. Run this too if you use other agents.' :
      agent.id === 'kiro-cli' ? 'Use shared sync if your Kiro CLI reads <code>.agents/skills/</code>. Older releases need the dedicated link above.' :
      'Choose this option to let agents discover the skill in shared folders. Grok Build CLI needs a link in <code>.grok/skills/</code>.'}
      Preview the links and check for skipped skills before applying.</p>
    ${command(syncSkill(skill, { dryRun: true }))}
    <p>Apply the previewed selection to <code>.agents/skills/</code> and <code>.claude/skills/</code>. Keep <code>--include</code> to select this skill. Sync records the selection in <code>skills-lock.json</code>.</p>
    ${command(syncSkill(skill))}
    <h3>Try it in ${agent.name}</h3>
    <p>Start a new session in this project.${agent.id === 'cline' ? ' Type <code>/</code> and select the skill in chat before adding your request.' : ''}${args ? ' ' + escape(portableExamples[skill]) + ' Replace the sample arguments with your own.' : ''}</p>
    ${command(invocation(agent, skill))}`;
}

function portableSetup(skills) {
  return `<section class="panel-card portable-section" id="portable">
    <h2>Use a portable skill</h2>
    <p>Choose an agent for project setup and a sample request.</p>
    ${agents.map(agent => `<details id="portable-${agent.id}" name="agent">
      <summary>${agent.name}</summary>
      ${sharingWarning(agent)}
      ${projectSetup()}
      ${skills.map(skill => skills.length === 1 ? trySkill(agent, skill) :
        `<details id="portable-${agent.id}-${skill}"><summary>${escape(skill)}</summary>
          <a href="#portable-${agent.id}">Install the bundle first ↑</a>
          ${trySkill(agent, skill)}</details>`).join('')}
      <a href="../../agents/${agent.id}/index.html">More skills for ${agent.name} →</a>
    </details>`).join('')}
  </section>`;
}

function agentPage(agent, entries) {
  const workflows = new Map(entries.flatMap(entry => entry.skills.map(skill => [skill, entry])));
  const skillLink = (skill, label) => {
    const entry = workflows.get(skill);
    if (!entry) throw Error('Unknown starter skill ' + skill);
    const fragment = 'portable-' + agent.id + (entry.skills.length > 1 ? '-' + skill : '');
    return `<a href="../../packages/${entry.id}/index.html#${fragment}">${label ? escape(label) : escape(entry.title) + ' ' + arrow}</a>`;
  };
  return `<article>
    <div class="detail-hero"><div class="wrap">
      <div class="crumb-row"><a class="back-link" href="../../index.html#catalog">← Pi catalog</a>
        <a href="../index.html">All supported agents</a>
      </div>
      <h1>${agent.name} skills</h1>
      <p class="intro">${escape(agent.intro)}</p>
      <a class="browse-skills" href="#skills">Browse ${workflows.size} skills ↓</a>
    </div></div>
    <div class="wrap detail-body detail-layout">
      ${sharingWarning(agent)}
      <div class="detail-main">
        <section class="panel-card agent-start">
          <h2>Install the bundle and enable one skill</h2>
          ${projectSetup()}
          ${trySkill(agent, agent.start)}
        </section>
        <section class="panel-card workflow-index" id="skills">
          <h2>Browse ${workflows.size} skills for ${agent.name}</h2>
          <label class="search" hidden><input type="search" placeholder="Search by skill or task" aria-label="Search skills"><span role="status"></span></label>
          <ul>${[...workflows.keys()].sort().map(skill => `<li data-task="${escape(workflows.get(skill).tasks[skill] + ' ' + portableExamples[skill])}">${skillLink(skill, skill)}</li>`).join('')}</ul>
        </section>
      </div>
      <aside class="detail-rail">
        <section class="rail-card">
          <h2>Check your setup</h2>
          <p>${escape(agent.tip)}</p>
          <p>Confirm that <code>${agent.folder}/${agent.start}/SKILL.md</code> exists in your project.${agent.needsProjectLink ? '' : agent.sharedFolder === agent.folder ? ' Shared sync uses the same folder.' : ` If you used shared sync, check <code>${agent.sharedFolder || '.agents/skills'}/${agent.start}/SKILL.md</code>.`}</p>
          <p>Previous Linux checks verified the starter skill install. ${agent.discovery ? 'Discovery verified in ' + agent.discovery + '.' : 'Client discovery is unverified.'} Workflow execution unverified.</p>
          <p><a href="${agent.docs}">${agent.id === 'cursor' ? 'Grok Build Agents Window' : agent.name} documentation ${arrow}</a></p>
          <a href="../../packages/agent-skills/index.html#download">Install from the ZIP without npm →</a>
        </section>
        <section class="rail-card"><h2>More ${agent.name} skills</h2>
          <div class="docs-links">${agent.next.map(skill => skillLink(skill)).join('')}</div>
          <p>Portable skills carry over the instructions and helper files. Native Pi commands, tools and interfaces still need Pi.</p>
        </section>
      </aside>
    </div>
  </article>`;
}

function setup(entry) {
  const isBundle = entry.id === bundle;
  const url = `${repo}/blob/main/${entry.id}/README.md`;
  return `<section class="rail-card" id="install">
    <h2>${isBundle ? 'Install in a project' : 'Install in Pi'}</h2>
    <p>Use a <a href="${repo}/blob/main/TECHNICAL.md#compatibility">supported, patched Node.js release</a>${isBundle ? ' and a project with a package.json' : ''}.
    Read the <a href="${url}">setup instructions and limitations ${arrow}</a> before running commands.
    ${!entry.commands.length ? 'The package guide describes npm installation after publication.' : ''}</p>
    ${isBundle ? '<p>Installing the bundle downloads the skills without enabling them.</p>' : ''}
    ${entry.commands.map(command).join('')}
    ${isBundle ? '<p><a href="#download">Install from a ZIP without npm</a></p>' : ''}
  </section>`;
}

function screenshot(assets) {
  return `<figure class="preview-frame">
    ${specimenBar('Local workspace')}
    <img class="preview" src="../../${assets.preview}" alt="${previewAlt}" loading="lazy">
    <figcaption>${previewAlt}</figcaption>
  </figure>`;
}

function safety(entry, guide) {
  const {notes, id} = entry;
  if (!notes && !guide) return '';
  return `<section class="safety-card">
    <h2><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 3 4 6.5v5.2c0 4.8 3.4 8.3 8 9.8 4.6-1.5 8-5 8-9.8V6.5Z"/><path d="M12 8.5v4.5M12 16h.01"/>
    </svg>Before you start</h2>
    ${guide && (!notes || id === webUI) ? `<p>${escape(guide.caution)}</p>` : ''}
    ${notes ? `<p class="notes">${escape(notes)}</p>` : ''}
  </section>`;
}

function portableDownload(download) {
  const url = download && repo + '/releases/download/' + download.tag + '/' + download.file;
  return `<aside class="portable-notice" id="download">
    <strong>Install without npm</strong>
    <p>Verify the ZIP against the matching SHA-256 file, then extract it outside your project. Review the skill and its scripts. Copy its entire folder into your <a href="${repo}/blob/main/agent-skills/TECHNICAL.md#agent-specific-links">agent’s project skills folder</a> or into <code>.agents/skills/</code> and <code>.claude/skills/</code> for shared setup. Grok Build CLI uses <code>.grok/skills/</code>. Check for an existing copy first.</p>
    ${url ? `<a href="${url}">Download ZIP · ${download.version}</a> · <a href="${url}.sha256">SHA-256</a>`
      : `<a href="${repo}/releases">Check GitHub Releases for a skills ZIP ${arrow}</a>`}
    · <a href="${repo}/blob/main/agent-skills/TECHNICAL.md#manual-installation">Installation guide</a>
  </aside>`;
}

function ompSetup({id, type, skills, version, ompVersion}, docs) {
  if (!ompVersion) return '';
  const reference = {
    'pi-package-webui': 'README.md#use-omp',
    'pi-package-qt-webui': 'README.md#use-omp',
    'pi-package-remote-webui': 'TECHNICAL.md#omp-setup',
    'pi-skill-subagent-governance': 'README.md#use-it-in-omp',
    'pi-skill-project-readme': 'TECHNICAL.md#omp-local-checkout',
    'pi-extension-cursor-composer': 'README.md#omp',
  }[id] ?? 'README.md#install';
  const converted = id.startsWith('pi-package-prompts-') || id === 'pi-package-learnings';
  const evidence = converted
    ? 'The earlier OMP check covered prompt templates. Start the new skills with <code>/skill:&lt;name&gt;</code>.'
    : `The local check used package ${escape(ompVersion)} with OMP 19.2.1.${version === ompVersion ? '' : ' This page describes ' + escape(version) + '.'}`;
  return `<section class="rail-card" id="omp">
    <h2>Set up in OMP</h2>
    <p><a href="${docs}${reference}">Check the OMP instructions ${arrow}</a></p>
    ${type === 'Skill' ? `<p>From the root of your Forge checkout, link this skill for your OMP user. The link applies across projects. Keep the checkout in place.</p>
      ${command('omp plugin link "$PWD/' + id + '"')}
      <p>Start a new session. To check which instructions OMP found, run this in your terminal.</p>
      ${command('omp read skill://' + skills[0])}` : ''}
    <p>${evidence} <a href="${repo}/blob/main/omp.md">See the test record ${arrow}</a></p>
  </section>`;
}

function detail(entry, ranking, assets) {
  const {title, description, name, id, type, features, hosts, skills} = entry;
  const guide = guides.find(g => g.pkg === id);
  const docs = `${repo}/blob/main/${id}/`;
  const count = ranking?.counts.get(name);
  return `<article>
    <div class="detail-hero"><div class="wrap">
      <div class="crumb-row">
        <a class="back-link" href="../../index.html#catalog">← Catalog</a>
        <span class="type-pill"><i class="${type}" aria-hidden="true"></i>${type}</span>
        ${count !== undefined ? `<span class="metric-pill">${count.toLocaleString('en-US')} weekly npm ${count === 1 ? 'download' : 'downloads'} · ${ranking.date} UTC</span>` : ''}
      </div>
      <h1>${escape(title)}</h1><p class="intro">${escape(description)}</p>
      <div class="meta-strip">
        <code class="pkg-slug">${escape(name)}</code>
        <p class="compat-line">${id === bundle ? hosts.join(' · ') : 'Pi'}${entry.ompVersion ? ' · <a href="#omp">OMP setup and limits ↓</a>' : ''}</p>
      </div>
    </div></div>
    <div class="wrap detail-body detail-layout">
      ${safety(entry, guide)}
      <div class="detail-main">
        ${id === webUI ? screenshot(assets) : ''}
        ${id === bundle ? agentLinks('../../') : ''}
        ${id === bundle ? portableDownload(assets.download) : ''}
        ${guide ? `<a class="guide-link" href="../../guides/${guide.id}/index.html">Guide · ${escape(guide.title)} →</a>` : ''}
        ${skills.length ? `<aside class="portable-notice"><strong><a href="../../agents/index.html">Portable skills for ${agents.length} agents</a></strong>
          <p>You can use the skills listed below with <a href="../agent-skills/index.html">Firstpick Agent Skills</a>. Native commands and interfaces still need their original host.</p>
          <a href="#portable">Set up ${skills.length === 1 ? escape(skills[0]) : 'a portable workflow'} ↓</a></aside>` : ''}
        ${features.length ? `<section class="panel-card">
          <h2>${type === 'Skill' ? 'Helpful when' : 'What you can do'}</h2>
          <ul class="cap-list">${features.map(f => `<li>${escape(f)}</li>`).join('')}</ul>
        </section>` : ''}
        ${skills.length ? portableSetup(skills) : ''}
      </div>
      <aside class="detail-rail" aria-label="Installation and documentation">
        ${setup(entry)}
        ${ompSetup(entry, docs)}
        <section class="rail-card"><h2>Documentation</h2>
          <div class="docs-links">
            <a href="${docs}README.md">Full usage guide ${arrow}</a>
            <a href="${docs}TECHNICAL.md">Technical reference ${arrow}</a>
          </div>
        </section>
      </aside>
    </div>
  </article>`;
}

function tutorial(guide, entry, assets) {
  const related = guides.filter(other => other.id !== guide.id);
  return `<article>
    <div class="detail-hero"><div class="wrap">
      <div class="crumb-row">
        <a class="back-link" href="../../index.html#guides">← All guides</a>
        <span class="type-pill">Practical guide</span>
      </div>
      <h1>${escape(guide.title)}</h1><p class="intro">${escape(guide.intro)}</p>
      <div class="meta-strip">
        <a class="btn-secondary" href="../../packages/${entry.id}/index.html">Check ${escape(entry.title)} requirements →</a>
      </div>
    </div></div>
    <div class="wrap detail-body guide-layout">
      <aside class="safety-banner">${escape(guide.caution)}</aside>
      ${setup(entry)}
      <div class="guide-main">
        ${entry.id === webUI ? screenshot(assets) : ''}
        <section class="panel-card">
          <h2>Try it in Pi</h2>
          <ol class="guide-steps">${guide.steps.map(s => `<li>${escape(s)}</li>`).join('')}</ol>
        </section>
      </div>
      <nav class="panel-card more-guides" aria-label="More practical guides">
        <h2>More practical guides</h2>
        <div class="more-guides-grid">
          ${related.map(g => `<a href="../${g.id}/index.html">${escape(g.title)}${arrow}</a>`).join('')}
        </div>
      </nav>
    </div>
  </article>`;
}

export async function build(verification = '', fetcher, releaseFetcher) {
  const entries = catalog();
  const roam = roamPlugins();
  const snapshot = fetcher && await registrySnapshot(fetcher);
  const released = publishedVersions(roam.map(plugin => plugin.name), snapshot);
  const ranking = snapshot && downloadRanking([...entries, ...roam.filter(plugin => released.has(plugin.name))], snapshot);
  const out = mkdtempSync(join(tmpdir(), 'forge-pages-'));
  writeFileSync(join(out, installer), readFileSync(join(import.meta.dirname, '..', installer)));
  function versionedAsset(file, bytes = readFileSync(join(import.meta.dirname, file))) {
    writeFileSync(join(out, file), bytes);
    const version = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
    return `${file}?v=${version}`;
  }
  const assets = {
    download: releaseFetcher && await skillsDownload(releaseFetcher),
    artwork: emitArtwork(entries, out, versionedAsset),
    style: versionedAsset('style.css'), client: versionedAsset('client.js'),
    logo: versionedAsset('forge.svg'), layers: versionedAsset('layers.svg'),
    preview: versionedAsset('web-ui.png', source('pi-package-webui/images/compact/main-window.png')),
  };
  const plugins = roam.map(({shot, ...plugin}) => ({
    ...plugin, npm: released.get(plugin.name),
    image: shot && {src: versionedAsset('images/' + plugin.id + '.png', shot.bytes), alt: shot.alt},
  }));
  const paths = [];
  function emit(path, title, description, body) {
    mkdirSync(join(out, path), {recursive: true});
    writeFileSync(join(out, path, 'index.html'), page(path, title, description, body, verification, assets));
    paths.push(path);
  }
  emit('', 'Extensions, skills and packages', 'Search Pi coding agent extensions, skills, packages and Pi Roam plugins by task. Find install commands and check agent compatibility.', home(entries, plugins, ranking, assets));
  for (const entry of entries) {
    emit(`packages/${entry.id}/`, entry.title, entry.description, detail(entry, ranking, assets));
  }
  emit('agents/', 'Agent compatibility', 'Compare Pi, Oh My Pi and portable skill setup for ' + agents.map(a => a.name).join(', ') + '.', compatibilityPage());
  for (const agent of agents) {
    emit(`agents/${agent.id}/`, agent.name + ' skills', agent.intro, agentPage(agent, entries));
  }
  for (const guide of guides) {
    emit(`guides/${guide.id}/`, guide.title, guide.intro, tutorial(guide, entries.find(e => e.id === guide.pkg), assets));
  }
  writeFileSync(join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map(path => `  <url><loc>${origin}${path}</loc></url>`).join('\n')}
</urlset>\n`);
  return out;
}

if (import.meta.main) {
  const fetcher = process.argv.includes('--with-downloads') ? fetch : undefined;
  console.log(await build(process.env.GOOGLE_SITE_VERIFICATION, fetcher, fetcher));
}
