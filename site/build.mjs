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
import { groupNotes, noteHeadings } from './notes.mjs';
import { portableArguments, portableExamples } from './portable-examples.mjs';
import { relatedTools } from './related.mjs';
import { roamPlugins } from './roam.mjs';

const repo = 'https://github.com/Firstp1ck/pi-coding-agent-forge';
const origin = 'https://paf.firstpick.dev/';
const installer = 'install.sh';
const bundle = 'agent-skills';
const webUI = 'pi-package-webui';
const previewAlt = 'Pi Web UI showing project threads, a conversation and changed files in the Inspector';
const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const internalArrow = '<span class="arrow" aria-hidden="true">→</span>';
const externalArrow = '<span class="arrow" aria-hidden="true">↗</span>';

function page(path, title, description, content, verification, assets, section, toolCount) {
  const root = '../'.repeat(path.split('/').filter(Boolean).length) || './';
  const sections = [
    ['Catalog', 'index.html#catalog', ''],
    ['Guides', 'index.html#guides'],
    ['Pi Roam', 'pi-roam/index.html', 'pi-roam/'],
    ['Other agents', 'agents/index.html', 'agents/'],
  ].map(([name, href, ownPath]) => {
    const current = name === section ? ` aria-current="${path === ownPath ? 'page' : 'true'}"` : '';
    return `<a href="${root}${href}"${current}>${name}</a>`;
  });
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
<div class="nav-sections">${sections.join('')}</div>
<a class="nav-external" href="${repo}">GitHub ${externalArrow}</a>
</nav></header>
<main id="main">${content}</main>
<footer><div class="wrap">
<div class="footer-about"><strong>Pi Forge</strong><p>Extensions, skills and packages for the Pi coding agent. Open source on GitHub.</p></div>
<nav aria-labelledby="footer-browse"><h2 id="footer-browse">Browse</h2>
<a href="${root}index.html#catalog">All ${toolCount} tools</a>
<a href="${root}pi-roam/index.html">Pi Roam plugins</a>
<a href="${root}index.html#guides">Practical guides</a></nav>
<nav aria-labelledby="footer-agents"><h2 id="footer-agents">Other agents</h2>
<a href="${root}agents/index.html">Agent compatibility</a>
<a href="${root}packages/${bundle}/index.html">Portable skills bundle</a>
<a href="${repo}/blob/main/omp.md">OMP test record ${externalArrow}</a></nav>
<nav aria-labelledby="footer-project"><h2 id="footer-project">Project</h2>
<a href="${repo}">Source on GitHub ${externalArrow}</a>
<a href="${repo}/issues">Report an issue ${externalArrow}</a></nav>
</div></footer>
</body></html>`;
}

// Searches offered when nothing matches. A test checks that each one names at least one tool.
export const suggestions = [
  ['git', 'Git and pull requests'], ['workbook', 'Excel workbooks'], ['search', 'Web search'],
  ['review', 'Code review'], ['remote', 'Use Pi from a phone'],
];

function filters(entries) {
  const choices = [['', 'All'], ['Extension', 'Extensions'], ['Skill', 'Skills'], ['Package', 'Packages'], ['Plugin', 'Plugins']];
  return `<fieldset><legend>Type</legend>${choices.map(([type, label]) => {
    const count = type ? entries.filter(entry => entry.type === type).length : entries.length;
    return `<label><input type="radio" name="type" value="${type}"${type ? '' : ' checked'}><span>${type ? `<i class="${type}" aria-hidden="true"></i>` : ''}<span class="type-name">${label}</span> <b>${count}</b></span></label>`;
  }).join('')}</fieldset>`;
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
  return `<div class="mast">
    <div class="wrap">
      <div class="mast-copy">
        <img class="mast-blueprint" src="./${assets.layers}" alt="">
        <h1>Tools for your<br>Pi coding agent<span>.</span></h1>
        <p class="lead">Find Pi extensions, skills and packages by task.<br>Check OMP or portable skill setup, then copy the install command.</p>
        <div class="hero-actions">
          <a class="btn-primary" href="#catalog">Browse ${entries.length + plugins.length} tools <span aria-hidden="true">↓</span></a>
          ${guide ? `<a class="btn-secondary" href="guides/${guide.id}/index.html">${escape(guide.title)} ${internalArrow}</a>` : ''}
          <a class="btn-secondary" href="pi-roam/index.html">Pi Roam plugins ${internalArrow}</a>
        </div>
        <section class="hero-install" aria-labelledby="bundle-install-heading">
          <div class="hero-install-head">
            <h2 id="bundle-install-heading">Install the skills bundle</h2>
            <a href="packages/${bundle}/index.html#install">Setup and ZIP download ${internalArrow}</a>
          </div>
          <p>Needs curl, sh, Node.js and npm. Downloads the skills without enabling them.</p>
          ${installerCommand()}
        </section>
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
    <span class="guide-icon">${icons[guide.id] ? `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[guide.id]}</svg>` : packageIcon(guide.pkg)}</span>
    <span class="guide-card-title">${escape(guide.title)}</span>
    <span class="guide-card-desc">${escape(guide.intro)}</span>
  </a>`;
}

function newRelease(ranking, name) {
  const release = ranking?.metadata.get(name)?.release;
  return ranking?.counts.get(name) === 0 && release?.days <= 30 ? release : undefined;
}

function releaseAge({date, days}) {
  return `<time datetime="${date}" title="Published ${date} UTC">${days ? days + 'd ago' : '&lt;1d ago'}</time>`;
}

function listing(e, ranking, assets, {root = '', large = false} = {}) {
  const plugin = e.type === 'Plugin';
  const href = `${root}packages/${e.id}/index.html`;
  const meta = ranking?.metadata.get(e.name);
  const weekly = ranking?.counts.get(e.name);
  const fresh = newRelease(ranking, e.name);
  const total = weekly === undefined ? 'Downloads unavailable' :
    fresh ? `<strong class="new">New</strong> released ${releaseAge(fresh)}` :
    `<strong>${weekly.toLocaleString('en-US')}</strong> ${weekly === 1 ? 'download' : 'downloads'} / wk`;
  const age = meta?.release;
  const downloads = ranking ? `<span class="downloads">${total}</span>` : '';
  const image = plugin ? e.image : e.id === webUI ? {src: assets.preview, alt: previewAlt} : assets.artwork.get(e.id);
  const hosts = e.hosts.filter(host => ['Pi', 'OMP', 'Pi Roam'].includes(host));
  if (e.skills?.length) hosts.push(`<a href="${href}#portable">Portable skills</a>`);
  if (e.id === bundle) hosts.push('Portable skills');
  const art = image
    ? `<a class="art" href="${root}${image.src}" data-preview="${escape(e.title)}" aria-label="Enlarge ${escape(e.title)} ${image.illustrated ? 'illustrated example' : 'preview'}">
        <img src="${root}${image.src}${image.illustrated ? '#icon' : ''}" alt="${escape(image.alt)}" loading="lazy">
        <span class="zoom" aria-hidden="true">${glyph('zoom')}</span>
      </a>`
    : `<div class="art" aria-hidden="true">${plugin ? glyph(e.icon) : packageIcon(e.id)}</div>`;
  return `<article class="listing" data-type="${e.type}" id="card-${e.id}">
    <div class="thumbnail">
      ${art}
      ${large ? '' : downloads}
    </div>
    <div class="listing-body">
      <h3><a class="entry" href="${href}" title="${escape(e.name)}">${escape(e.title)}${internalArrow}</a></h3>
      ${large ? downloads : `<div class="compatibility"><span class="kind">${e.type}</span> <span>${hosts.join(' · ')}</span></div>`}
      <p class="description">${escape(e.description)}</p>
      <div class="resources">
        ${age && !fresh ? releaseAge(age) : ''}
        <a href="${repo}/tree/main/${e.id}">${glyph('repo')}Source</a>
        ${plugin || e.commands.length ? `<a class="requirements" href="${href}">Setup &amp; safety</a>` : ''}
      </div>
      ${e.id === 'pi-package-remote-webui' ? '<p class="install-note">Use Web UI 0.11.6 or later in the 0.x series and Node.js 22.19+ on a trusted network. Keep the QR code and PIN private.</p>' : ''}
      ${e.id === bundle ? '<p class="install-note">Downloads the bundle only. Choose one agent or share a skill in the setup guide.</p>' : ''}
      ${e.skills?.length || e.id === bundle || e.ompVersion ? '<a class="host-setup" hidden></a>' : ''}
      <div class="quick-install">${e.commands.length ? e.commands.map(cardCommand).join('') : `<a href="${href}${plugin ? '#install">Install from source' : '">Check installation requirements'} →</a>`}</div>
    </div>
  </article>`;
}

function lightbox() {
  return `<dialog class="lightbox" aria-labelledby="preview-title">
  <form method="dialog">
    <h2 id="preview-title"></h2>
    <a target="_blank" rel="noopener">Full size ${internalArrow}</a>
    <button aria-label="Close preview" autofocus>×</button>
  </form>
  <img alt="">
  <p role="status"></p>
</dialog>`;
}

function roamPage(plugins, ranking, assets) {
  return `<article>
    <div class="detail-hero"><div class="wrap">
      <div class="crumb-row"><a class="back-link" href="../index.html#catalog">← Full catalog</a></div>
      <h1>Pi Roam plugins</h1>
      <p class="intro">Pi Roam runs as a server on your machine, and you work in it from a browser. These plugins add to it. They don’t load in the Pi terminal agent or OMP.</p>
    </div></div>
    <section class="wrap roam-page" aria-labelledby="plugins-heading">
      <h2 class="section-title" id="plugins-heading">All plugins <span class="total">${plugins.length}</span></h2>
      <div class="grid plugin-grid">${plugins.map(plugin => listing(plugin, ranking, assets, {root: '../', large: true})).join('')}</div>
    </section>
  </article>
  ${lightbox()}`;
}

function home(packages, plugins, ranking, assets) {
  let entries = [...packages, ...plugins];
  // Counts exist only for released packages, so an unreleased plugin is not missing data.
  const released = packages.length + plugins.filter(plugin => plugin.npm).length;
  let summary = '';
  let asOf = '';
  if (ranking) {
    const {counts, date} = ranking;
    const count = entry => counts.get(entry.name) ?? -1;
    entries = [...entries].sort((a, b) => count(b) - count(a) || a.name.localeCompare(b.name, 'en'));
    asOf = `Weekly totals as of ${date} UTC${counts.size === released ? '' : ' · Data for ' + counts.size + ' of ' + released + ' packages'}`;
    summary = `<p class="ranking" hidden><strong id="order">npm downloads</strong> · ${asOf}</p>`;
  } else if (ranking === null) {
    summary = '<p class="ranking">npm downloads unavailable</p>';
  }
  entries = entries.map(entry => ({...entry, ranked: ranking?.counts.has(entry.name)}));
  const index = entries.map(({title, id, name, type, hosts, search, ranked}) => ({title, id, name, type, hosts, search, ranked}));
  const groups = catalogSections(entries);
  const popular = groups.some(group => group.id === 'popular' && group.count);
  const sections = groups.map(group => `
    <section data-group="${group.id}"${group.id === 'Plugin' ? ' id="pi-roam"' : ''} aria-labelledby="title-${group.id}"${group.count ? '' : ' hidden'}>
      <h2 class="section-title" id="title-${group.id}">
        <span class="group-name">${group.title}</span>${['popular', 'named', 'mentioned'].includes(group.id) ? '' : ` <span class="total">${group.count}</span>`}
      </h2>${group.id === 'popular' && asOf ? `
      <p class="ranking">${asOf}</p>` : ''}
      <div class="grid">${group.preview.map(e => listing(e, ranking, assets)).join('')}</div>
      <details${group.extra.length ? '' : ' hidden'}>
        <summary><span class="show-all">${group.showAll}</span><span class="show-fewer">${group.showFewer}</span></summary>
        <div class="grid">${group.extra.map(e => listing(e, ranking, assets)).join('')}</div>
      </details>
    </section>${group.id === 'popular' ? agentLinks('') : ''}`).join('');
  return `${hero(packages, plugins, ranking, assets)}
  <div class="wrap" id="catalog">
    <div class="dock"><form id="filters" role="search" hidden>
      <div class="search-row">
        <label class="search">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M15 15l7 7"/></svg>
          <input type="search" aria-label="Search packages and documentation" aria-keyshortcuts="/" placeholder="Search packages or tasks…" name="q" autocomplete="off">
          <kbd class="kbd" aria-hidden="true">/</kbd>
        </label>
        <button type="button" id="clear-search" aria-label="Clear search" hidden>×</button>
        <button type="button" id="filter-toggle" aria-expanded="false" aria-controls="filter-controls">Filters</button>
      </div>
      <div class="filter-controls" id="filter-controls">
        ${filters(entries)}
        <label class="host-choice"><span>Agent</span>
          <select name="host"><option value="">All agents</option><option>Pi</option><option>OMP</option><option>Pi Roam</option>
            ${agents.map(agent => `<option data-guide="${agent.id}">${agent.name}</option>`).join('')}
          </select>
        </label>
        <a id="agent-guide" href="agents/index.html" hidden>All supported agents →</a>
      </div>
    </form></div>
    <noscript>Browse the full catalog below. Enable JavaScript for search and filters.</noscript>
    <div class="results${popular ? ' idle' : ''}"><div><p role="status" id="count">${entries.length} results</p>${summary}</div><button id="reset" hidden>Clear search and filters</button></div>
    ${sections}
    <div id="empty" hidden>
      <h2></h2>
      <p id="empty-hint"></p>
      <div id="suggestions">${suggestions.map(([term, label]) => `<a href="#q=${encodeURIComponent(term)}">${label}</a>`).join('')}</div>
      <div class="empty-actions">
        <button type="button" id="drop-filters">Remove the filters</button>
        <button type="button" id="clear-all">Clear search and filters</button>
        <a id="ask" href="${repo}/issues/new?title=${encodeURIComponent('Tool request: ')}">Ask for this tool on GitHub ${externalArrow}</a>
      </div>
    </div>
    <section id="guides" aria-labelledby="guides-heading">
      <h2 id="guides-heading">Practical guides</h2>
      <p class="guides-sub">Pick a task to walk through setup, safety checks and a first run in Pi.</p>
      <div class="guides-grid">${guides.map(guideCard).join('')}</div>
    </section>
  </div>
  ${lightbox()}
  <script type="application/json" id="index">${JSON.stringify(index).replaceAll('<', '\\u003c')}</script>`;
}

function command(text) {
  return commandBox(escape(text));
}

function installerCommand() {
  return command(`curl -fsSL ${origin}${installer} | sh`).replace(origin, origin + '<wbr>');
}

function commandBox(code, label, kind = '') {
  return `<div class="command${kind}">${label ? `<span class="command-label">${label}</span>` : ''}<code>${code}</code><button type="button" hidden>Copy</button></div>
    <div class="feedback" role="status"></div>`;
}

/** Split a command that ends in a package name, so CSS can shorten its start and keep the name readable. */
function cardCommand(text) {
  const split = text.match(/^(.+\/)([\w.-]+)$/);
  if (!split) return command(text);
  const [, start, name] = split;
  return commandBox(`<span class="command-start" style="--name: ${name.length}">${escape(start)}</span><span class="command-name">${escape(name)}</span>`);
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
      <p>We checked one starter skill per agent on Linux. Its files landed in the right project folder for all ${agents.length} agents. <strong>We haven’t run a full task with a skill in any of them yet.</strong></p>
      <table class="agent-matrix" aria-label="Portable skill compatibility">
        <thead><tr class="matrix-head"><th scope="col">Setup guide</th><th scope="col">Project folder</th><th scope="col">Agent finds the skill</th></tr></thead>
        <tbody>${agents.map(agent => `<tr class="matrix-row">
          <th scope="row"><a href="${agent.id}/index.html">${agent.name} →</a></th><td><code>${agent.folder}/</code></td>
          <td class="${agent.discovery ? 'checked' : ''}" data-label="Agent finds the skill"><span>${agent.discovery ? '<span aria-hidden="true">✓ </span>Checked in ' + agent.discovery : 'Not checked'}</span></td>
        </tr>`).join('')}</tbody>
      </table>
      <p>“Checked” means that the agent listed skills from its folder in an earlier check. We haven’t checked this in the other agents, so confirm it in yours before you rely on a skill. <a href="${repo}/blob/main/agent-skills/TECHNICAL.md#agent-specific-links">Folders and limitations ${externalArrow}</a></p>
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

function steps(items, start = 1) {
  return `<ol class="setup-steps" role="list"${start > 1 ? ` start="${start}"` : ''}>${items.map(item => `<li>${item}</li>`).join('')}</ol>`;
}

function projectSetup() {
  return `<h3>Download the bundle</h3>
    <p>Use Node.js 22.20 or newer and npm. Run the setup commands in the root of a trusted project with a <code>package.json</code>. Install the bundle once per project.</p>
    ${command(installBundle)}
    <p>Keep the project dependencies installed. The links point to the bundle in <code>node_modules</code>. If your workspace installs it in a parent folder, <a href="../../packages/agent-skills/index.html#download">use the ZIP</a>.</p>`;
}

function reservedName(agent, skill) {
  return agent.id === 'claude-code' && skill === 'ship' ? `<p>Claude Code reserves <code>/ship</code> when its built-in workflow is available.
      That command can commit and push changes. To draft release notes, use
      <a href="#portable-claude-code-release-new">release-new</a> instead.
      <a href="https://code.claude.com/docs/en/skills#resolve-skills-that-share-a-name">How Claude Code handles duplicate names ${externalArrow}</a></p>` : '';
}

function trySkill(agent, skill) {
  const args = portableArguments[skill];
  return [`<h3>Check ${escape(skill)} before you link it</h3>
    <p>Review the skill and its helper scripts in <code>node_modules/@firstpick/agent-skills/dist/skills/${escape(skill)}/</code>. Skills can change files or use paid services with your agent’s permissions.</p>
    ${command('npx --offline firstpick-skills --show ' + skill)}`,
  `<h3>Link it into ${agent.name}</h3>
    <p>${agent.needsProjectLink ? `${agent.name} needs this link, even if you also share the skill. ` : ''}${escape(agent.support)} Run this in a POSIX shell on a filesystem that supports symbolic links.</p>
    ${command(linkSkill(agent, skill))}
    <p>If the command stops, check for the bundle in this project’s <code>node_modules</code>, symbolic links in the destination path, or an existing skill. Inspect any existing copy before choosing which one to keep.</p>
    <details class="share"><summary>${agent.needsProjectLink ? 'Optional: also share it with other agents' : 'Or share it with other agents'} (2 commands)</summary>
      <p>${agent.needsProjectLink ? 'Keep the Grok link above. Run this too if you use other agents.' :
        agent.id === 'kiro-cli' ? 'Use shared sync if your Kiro CLI reads <code>.agents/skills/</code>. Older releases need the dedicated link above.' :
        'Choose this option to let agents discover the skill in shared folders. Grok Build CLI needs a link in <code>.grok/skills/</code>.'}
        Preview the links and check for skipped skills before applying.</p>
      ${command(syncSkill(skill, { dryRun: true }))}
      <p>Apply the previewed selection to <code>.agents/skills/</code> and <code>.claude/skills/</code>. Keep <code>--include</code> to select this skill. Sync records the selection in <code>skills-lock.json</code>.</p>
      ${command(syncSkill(skill))}
    </details>`,
  `<h3>Try it in ${agent.name}</h3>
    <p>Start a new session in this project.${agent.id === 'cline' ? ' Type <code>/</code> and select the skill in chat before adding your request.' : ''}${args ? ' ' + escape(portableExamples[skill]) + ' Replace the sample arguments with your own.' : ''}</p>
    ${command(invocation(agent, skill))}`];
}

function portableSetup(skills) {
  const single = skills.length === 1;
  return `<section class="panel-card portable-section" id="portable">
    <h2>Use ${single ? escape(skills[0]) : 'a skill'} in another agent</h2>
    <p>Pick your agent to see its setup commands and a sample request. They use the portable copy in <a href="../agent-skills/index.html">Firstpick Agent Skills</a>. Native commands and interfaces still need their original host. <a href="../../agents/index.html">Compare the ${agents.length} agents ${internalArrow}</a></p>
    <form class="agent-picker" autocomplete="off" hidden><fieldset><legend>Agent</legend>${agents.map((agent, i) =>
      `<label><input type="radio" name="agent" value="portable-${agent.id}"${i ? '' : ' checked'}><span>${agent.name}</span></label>`).join('')}</fieldset></form>
    ${agents.map(agent => `<details id="portable-${agent.id}" name="agent">
      <summary>${agent.name}</summary>
      ${sharingWarning(agent)}
      ${steps(single ? [projectSetup(), ...trySkill(agent, skills[0])] : [projectSetup()])}
      ${single ? '' : '<p>Then open the skill you want to use.</p>' + skills.map(skill => `<details id="portable-${agent.id}-${skill}"><summary>${escape(skill)}</summary>
          ${reservedName(agent, skill) || `<a href="#portable-${agent.id}">Step 1: install the bundle first ↑</a>
          ${steps(trySkill(agent, skill), 2)}`}</details>`).join('')}
      <a class="more-skills" href="../../agents/${agent.id}/index.html">More skills for ${agent.name} →</a>
    </details>`).join('')}
  </section>`;
}

function agentPage(agent, entries) {
  const workflows = new Map(entries.flatMap(entry => entry.skills.map(skill => [skill, entry])));
  const skillLink = (skill, label) => {
    const entry = workflows.get(skill);
    if (!entry) throw Error('Unknown starter skill ' + skill);
    const fragment = 'portable-' + agent.id + (entry.skills.length > 1 ? '-' + skill : '');
    return `<a href="../../packages/${entry.id}/index.html#${fragment}"${label ? ` aria-describedby="about-${skill}">${escape(label)}` : `>${escape(entry.title)} ${internalArrow}`}</a>`;
  };
  return `<article>
    <div class="detail-hero"><div class="wrap">
      <div class="crumb-row"><a class="back-link" href="../index.html">← All supported agents</a></div>
      <h1>${agent.name} skills</h1>
      <p class="intro">Add portable skills to ${agent.name} in four steps: download the bundle, check a skill, link it into your project, then try it.</p>
      <div class="hero-actions"><a class="btn-secondary" href="#skills">Browse ${workflows.size} skills ↓</a></div>
    </div></div>
    <div class="wrap detail-body detail-layout">
      ${sharingWarning(agent)}
      <div class="detail-main">
        <section class="panel-card agent-start">
          <h2>Set up your first skill</h2>
          <p>${escape(agent.intro)}</p>
          ${steps([projectSetup(), ...trySkill(agent, agent.start)])}
        </section>
      </div>
      <aside class="detail-rail">
        <section class="rail-card">
          <h2>Check your setup</h2>
          <p>${escape(agent.tip)}</p>
          <p>Confirm that <code>${agent.folder}/${agent.start}/SKILL.md</code> exists in your project.${agent.needsProjectLink ? '' : agent.sharedFolder === agent.folder ? ' Shared sync uses the same folder.' : ` If you used shared sync, check <code>${agent.sharedFolder || '.agents/skills'}/${agent.start}/SKILL.md</code>.`}</p>
          <p>Previous Linux checks verified the starter skill install. ${agent.discovery ? 'Discovery verified in ' + agent.discovery + '.' : 'Client discovery is unverified.'} Workflow execution unverified.</p>
          <p><a href="${agent.docs}">${agent.id === 'cursor' ? 'Grok Build Agents Window' : agent.name} documentation ${externalArrow}</a></p>
          <a href="../../packages/agent-skills/index.html#download">Install from the ZIP without npm →</a>
        </section>
        <section class="rail-card"><h2>More ${agent.name} skills</h2>
          <div class="docs-links">${agent.next.map(skill => skillLink(skill)).join('')}</div>
          <p>Portable skills carry over the instructions and helper files. Native Pi commands, tools and interfaces still need Pi.</p>
        </section>
      </aside>
      <section class="panel-card workflow-index" id="skills">
        <h2>Browse ${workflows.size} skills for ${agent.name}</h2>
        <label class="search" hidden><input type="search" placeholder="Search by skill or task" aria-label="Search skills"><span role="status"></span></label>
        <ul role="list">${[...workflows.keys()].sort().map(skill => `<li data-example="${escape(portableExamples[skill])}">${skillLink(skill, skill)}<p id="about-${skill}">${escape(workflows.get(skill).tasks[skill])}</p></li>`).join('')}</ul>
        <button type="button" class="more-rows" hidden>Show <span class="wide">${workflows.size - 15}</span><span class="narrow">${workflows.size - 8}</span> more skills</button>
      </section>
    </div>
  </article>`;
}

function mainCommand(text) {
  return `<div class="main-command">${command(text)}</div>`;
}

function roamSetup({id, name, title, host, npm, commands}) {
  return `<section class="rail-card" id="install">
    <h2>Install in Pi Roam</h2>
    ${npm ? `${commands.map(mainCommand).join('')}
    <p>You can also open <strong>Plugins → Add plugin</strong> in Pi Roam and enter <code>npm:${name}</code>.</p>`
    : `<p>We haven’t confirmed an npm release of ${escape(title)} yet, so install it from the Forge repository. On the machine that runs Pi Roam, clone the Forge. Keep the folder, because Pi Roam loads the plugin from there.</p>
    ${command(`git clone ${repo}.git && cd pi-coding-agent-forge`)}
    <p>Then install the plugin by its folder.</p>
    ${mainCommand(`pi-roam plugin install "$PWD/${id}"`)}
    <p>Use one source per plugin. Before you switch to an npm release later, remove the folder source in <strong>Plugins</strong>.</p>`}
    <p>Start Pi Roam ${host} or a later 1.x version. You need to be an owner of that Pi to add plugins.
    Read the <a href="${repo}/blob/main/${id}/README.md">setup instructions and limitations ${externalArrow}</a> before running commands.</p>
    <p>Check that <strong>Plugins</strong> in Pi Roam shows it as loaded.</p>
    <p><a href="https://www.npmjs.com/package/@earendil-works/pi-roam">Pi Roam</a> runs as a server on your machine, and you work in it from a browser. This plugin doesn’t load in the Pi terminal agent or OMP.</p>
  </section>`;
}

function bundleSetup({commands}, download) {
  const docs = `${repo}/blob/main/${bundle}/`;
  return `<section class="panel-card install-options" id="install">
    <div class="install-head"><h2>Choose how to install</h2><p>Every option downloads the skills and enables none of them.</p></div>
    <div class="install-grid">
      <article>
        <h3>For one project</h3>
        <p>Needs Node.js, npm and a <code>package.json</code>.</p>
        ${commands.map(mainCommand).join('')}
      </article>
      <article>
        <h3>For your user</h3>
        <p>Needs <code>curl</code>, <code>sh</code>, Node.js and npm.</p>
        ${installerCommand()}
      </article>
      ${portableDownload(download)}
    </div>
    <p>Run the project command in the folder with your <code>package.json</code>, and the user command from any directory. For both, use a <a href="${repo}/blob/main/TECHNICAL.md#compatibility">supported, patched Node.js release</a>. Read the <a href="${docs}README.md">setup instructions and limitations ${externalArrow}</a> before running them.</p>
    <p>For the ZIP, verify it against the matching SHA-256 file, then extract it outside your project. Review the skill and its scripts. Copy its entire folder into your <a href="${docs}TECHNICAL.md#agent-specific-links">agent’s project skills folder</a> or into <code>.agents/skills/</code> and <code>.claude/skills/</code> for shared setup. Grok Build CLI uses <code>.grok/skills/</code>. Check for an existing copy first. <a href="${docs}TECHNICAL.md#manual-installation">ZIP installation guide ${externalArrow}</a></p>
  </section>`;
}

function setup(entry, download) {
  if (entry.type === 'Plugin') return roamSetup(entry);
  if (entry.id === bundle) return bundleSetup(entry, download);
  const url = `${repo}/blob/main/${entry.id}/README.md`;
  const main = entry.commands.find(text => text.endsWith('npm:' + entry.name)) ?? entry.commands.at(-1);
  return `<section class="rail-card" id="install">
    <h2>Install in Pi</h2>
    ${entry.commands.map(text => text === main ? mainCommand(text) : command(text)).join('')}
    <p>Use a <a href="${repo}/blob/main/TECHNICAL.md#compatibility">supported, patched Node.js release</a>.
    Read the <a href="${url}">setup instructions and limitations ${externalArrow}</a> before running commands.
    ${!entry.commands.length ? 'The package guide describes npm installation after publication.' : ''}</p>
  </section>`;
}

function screenshot(title, {src, alt}, badge, address) {
  return `<figure class="preview-frame">
    ${specimenBar(badge, address)}
    <a href="../../${src}" data-preview="${escape(title)}" aria-label="Enlarge ${escape(title)} screenshot"><img class="preview" src="../../${src}" alt="${escape(alt)}" loading="lazy"></a>
    <figcaption>${escape(alt)} <span class="zoom" aria-hidden="true"><span>Open larger view</span>${glyph('zoom')}</span></figcaption>
  </figure>`;
}

function visibleNotes(id, {open, folded}, guide) {
  return guide && (id === webUI || !open.length && !folded.length) ? [guide.caution, ...open] : open;
}

/**
 * Estimate whether the warning is taller than the install card beside it, in lines of text.
 * The desktop grid needs to know, because CSS can't compare two cards. A wrong guess near
 * the limit costs a line or two of empty space in the shorter card.
 */
function warningClass({id, type, commands, npm}, notes, guide) {
  // The install options of the bundle span both columns, so nothing sits beside the warning.
  if (id === bundle) return ' wide-install';
  const lines = text => Math.ceil(text.length / 88);
  const plugin = type === 'Plugin';
  const visible = visibleNotes(id, notes, guide);
  const warning = visible.reduce((sum, text) => sum + lines(text) + .4, plugin ? 3 : 0) + notes.folded.length * 1.5;
  const install = plugin ? (npm ? 17 : 28) : commands.length > 1 ? 11 : 6.5;
  if (warning > install) return ' long-warning';
  const shortest = Math.min(...notes.folded.map(({text}) => lines(text)));
  return notes.folded.length && warning + shortest > install ? ' long-when-open' : '';
}

function safety({id, type}, notes, guide) {
  const {folded} = notes;
  const visible = visibleNotes(id, notes, guide);
  if (!visible.length && !folded.length && type !== 'Plugin') return '';
  return `<section class="safety-card">
    <h2><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 3 4 6.5v5.2c0 4.8 3.4 8.3 8 9.8 4.6-1.5 8-5 8-9.8V6.5Z"/><path d="M12 8.5v4.5M12 16h.01"/>
    </svg>Before you start</h2>
    ${visible.map(text => `<p class="note">${escape(text)}</p>`).join('')}
    ${type === 'Plugin' ? `<p>A plugin’s server code runs on your machine with access to all data in that Pi. Read the <a href="${repo}/blob/main/${id}/README.md">setup guide ${externalArrow}</a> and the <a href="${repo}/tree/main/${id}">source ${externalArrow}</a> before you install.</p>` : ''}
    ${folded.length ? `<div class="more-notes">${folded.map(({heading, text}) => `<details>
      <summary>${escape(heading)}</summary>
      <p>${escape(text)}</p>
    </details>`).join('')}</div>` : ''}
  </section>`;
}

function portableDownload(download) {
  const url = download && repo + '/releases/download/' + download.tag + '/' + download.file;
  return `<article id="download">
        <h3>Without npm</h3>
        <p>Needs a tool that checks SHA-256 and one that unpacks a ZIP. Some skills have helpers that need Node.js or Python.</p>
        <div class="zip-links">${url
    ? `<a class="btn-secondary" href="${url}">Download ZIP · ${download.version} ${externalArrow}</a> <a href="${url}.sha256">SHA-256 ${externalArrow}</a>`
    : `<a href="${repo}/releases">Check GitHub Releases for a skills ZIP ${externalArrow}</a>`}</div>
      </article>`;
}

/**
 * Form that opens a prefilled GitHub issue about an unchecked version. It sends nothing to
 * this site, so a page can only change when a maintainer updates the record in omp.md.
 */
function ompRequest({name, version}) {
  const tool = `${name} ${version}`;
  // Without the backticks, GitHub would notify the account that has the name of the npm scope.
  const template = `Package: \`${name}\`
Version: ${version}
OMP version:
What I tried:
What happened:`;
  return `<details class="omp-request">
      <summary>Ask for a check or report that it works</summary>
      <form method="get" action="${repo}/issues/new" target="_blank" rel="noopener">
        <fieldset>
          <legend>What do you want to send?</legend>
          <label><input type="radio" name="title" value="${escape('OMP check request: ' + tool)}" checked> Please check ${escape(version)}</label>
          <label><input type="radio" name="title" value="${escape('Works in OMP: ' + tool)}"> ${escape(version)} works for me</label>
        </fieldset>
        <label class="omp-details"><span>Details</span>
          <textarea name="body" rows="6" maxlength="2000" aria-describedby="omp-limit omp-secrets">${escape(template)}</textarea></label>
        <p id="omp-limit">Up to 2,000 characters fit here. You can add more on GitHub.</p>
        <p id="omp-secrets"><strong>The issue is public.</strong> Don’t paste passwords, tokens or other secrets.</p>
        <button aria-describedby="omp-next">Continue on GitHub ${externalArrow}</button>
        <p id="omp-next">This opens a new GitHub issue in a new tab. You can edit it, and you have to send it there. This page changes only after the maintainer has confirmed the check.</p>
      </form>
    </details>`;
}

/**
 * Card for a skill without a valid OMP result. It offers no setup, so the page claims no support.
 * Other tools without a result get no card: their documentation rules OMP out or calls it unfinished.
 */
function ompUnchecked(entry) {
  const {version, ompBeforeMerge} = entry;
  return `<section class="rail-card" id="omp">
    <h2>Not checked in OMP yet</h2>
    <dl class="omp-check">
      <div><dt>Last checked</dt><dd>${ompBeforeMerge ? escape(ompBeforeMerge) + ' on OMP 19.2.1' : 'Never'}</dd></div>
      <div class="is-unchecked"><dt>This page</dt><dd>${escape(version)}, not checked yet</dd></div>
    </dl>
    ${ompBeforeMerge ? '<p>Other skills were merged into this one after that check, so its result no longer counts.</p>' : ''}
    ${ompRequest(entry)}
  </section>`;
}

function ompSetup(entry, docs) {
  const {id, type, skills, version, ompVersion} = entry;
  if (!ompVersion) return type === 'Skill' ? ompUnchecked(entry) : '';
  const reference = {
    'pi-package-webui': 'README.md#use-omp',
    'pi-package-qt-webui': 'README.md#use-omp',
    'pi-package-remote-webui': 'TECHNICAL.md#omp-setup',
    'pi-skill-subagent-governance': 'README.md#use-it-in-omp',
    'pi-skill-project-readme': 'TECHNICAL.md#omp-local-checkout',
    'pi-extension-cursor-composer': 'README.md#omp',
  }[id] ?? 'README.md#install';
  const converted = id.startsWith('pi-package-prompts-') || id === 'pi-package-learnings';
  const checked = version === ompVersion;
  return `<section class="rail-card" id="omp">
    <h2>Set up in OMP</h2>
    <dl class="omp-check">
      <div><dt>Last checked</dt><dd>${escape(ompVersion)} on OMP 19.2.1</dd></div>
      <div class="${checked ? 'is-checked' : 'is-unchecked'}"><dt>This page</dt><dd>${escape(version)}, ${checked ? 'checked' : 'not checked yet'}</dd></div>
    </dl>
    ${converted && !checked ? '<p>The earlier OMP check covered prompt templates. Start the new skills with <code>/skill:&lt;name&gt;</code>.</p>' : ''}
    <p><a href="${docs}${reference}">Check the OMP instructions ${externalArrow}</a></p>
    ${type === 'Skill' ? `<p>From the root of your Forge checkout, link this skill for your OMP user. The link applies across projects. Keep the checkout in place.</p>
      ${command('omp plugin link "$PWD/' + id + '"')}
      <p>Start a new session. To check which instructions OMP found, run this in your terminal.</p>
      ${command('omp read skill://' + skills[0])}` : ''}
    <p><a href="${repo}/blob/main/omp.md">See the test record ${externalArrow}</a></p>
    ${checked ? '' : ompRequest(entry)}
  </section>`;
}

function relatedSection(picks) {
  return `<section class="related" aria-labelledby="related-heading">
    <h2 id="related-heading">Related tools</h2>
    <ul>${picks.map(({id, title, type, reason}) => `<li><a href="../${id}/index.html">
      <strong>${escape(title)}${type === 'Plugin' ? ' <small>for Pi Roam</small>' : ''} ${internalArrow}</strong>
      <span>${escape(reason)}</span>
    </a></li>`).join('')}</ul>
  </section>`;
}

function detail(entry, related, ranking, assets) {
  const {title, description, name, id, type, features, hosts, skills, npm} = entry;
  const guide = guides.find(g => g.pkg === id);
  const docs = `${repo}/blob/main/${id}/`;
  const count = ranking?.counts.get(name);
  const fresh = newRelease(ranking, name);
  const plugin = type === 'Plugin';
  const notes = groupNotes(id, entry.notes);
  const shot = id === webUI ? screenshot(title, {src: assets.preview, alt: previewAlt}, 'Local workspace') :
    plugin && entry.image ? screenshot(title, entry.image, 'Pi Roam', '127.0.0.1:8799') : '';
  return `<article class="tool-page">
    <div class="detail-hero"><div class="wrap">
      <div class="crumb-row">
        ${plugin ? `<nav class="breadcrumb" aria-label="Breadcrumb"><ol>
          <li><a href="../../index.html#catalog">Catalog</a></li>
          <li><a href="../../pi-roam/index.html">Pi Roam plugins</a></li>
          <li aria-current="page">${escape(title)}</li>
        </ol></nav>` : `<a class="back-link" href="../../index.html#catalog">← Catalog</a>`}
      </div>
      <h1>${escape(title)}${plugin ? ' <small>for Pi Roam</small>' : ''}</h1><p class="intro">${escape(description)}</p>
      <div class="meta-strip">
        <span class="type-pill"><i class="${type}" aria-hidden="true"></i>${type}</span>
        ${npm || !plugin ? `<a class="pkg-name" href="https://www.npmjs.com/package/${name}">${escape(name)} ${externalArrow}</a>` : `<code class="pkg-name">${escape(name)}</code>`}
        <p class="compat-line${id === bundle ? ' agent-names' : ''}">${type === 'Plugin' ? `Pi Roam ${entry.host} or a later 1.x version` : 'Works in ' + (id === bundle ? hosts.join(' · ') : 'Pi')}${entry.ompVersion ? ' · <a href="#omp">OMP setup and limits ↓</a>' : ''}</p>
        ${skills.length ? `<p class="compat-line agent-names"><a href="#portable">Portable ${skills.length === 1 ? 'skill' : 'skills'} ↓</a> for ${agents.map(agent => agent.name).join(' · ')}</p>` : ''}
        ${fresh ? `<span class="metric-pill"><strong>New</strong> · released ${releaseAge(fresh)}</span>` : count !== undefined ? `<span class="metric-pill">${count.toLocaleString('en-US')} weekly npm ${count === 1 ? 'download' : 'downloads'} · ${ranking.date}</span>` : ''}
      </div>
    </div></div>
    <div class="wrap detail-body detail-layout${warningClass(entry, notes, guide)}">
      ${safety(entry, notes, guide)}
      ${setup(entry, assets.download)}
      <div class="detail-main">
        ${shot}
        ${id === bundle ? agentLinks('../../') : ''}
        ${guide ? `<a class="guide-link" href="../../guides/${guide.id}/index.html">Guide · ${escape(guide.title)} →</a>` : ''}
        ${features.length ? `<section class="panel-card">
          <h2>${type === 'Skill' ? 'Helpful when' : 'What you can do'}</h2>
          <ul class="cap-list">${features.map(f => `<li>${escape(f)}</li>`).join('')}</ul>
        </section>` : ''}
        ${notes.tips.length ? `<section class="panel-card">
          <h2>Good to know</h2>
          <ul class="cap-list">${notes.tips.map(text => `<li>${escape(text)}</li>`).join('')}</ul>
        </section>` : ''}
        ${skills.length ? portableSetup(skills) : ''}
      </div>
      <aside class="detail-rail" aria-label="OMP setup and documentation">
        ${ompSetup(entry, docs)}
        <section class="rail-card"><h2>Documentation</h2>
          <div class="docs-links">
            <a href="${docs}README.md">Full usage guide ${externalArrow}</a>
            <a href="${docs}TECHNICAL.md">Technical reference ${externalArrow}</a>
            <a href="${repo}/issues/new?title=${encodeURIComponent(name + ': ')}">Report a problem ${externalArrow}</a>
          </div>
        </section>
      </aside>
      ${related.length ? relatedSection(related) : ''}
    </div>
  </article>
  ${shot ? lightbox() : ''}`;
}

// Escape first, so that the guide text can't add markup of its own.
function guideText(text) {
  return escape(text).replace(/`([^`]+)`|\*\*(.+?)\*\*|\[([^\]]+)\]\((#[\w-]+)\)/g, (match, code, label, link, target) =>
    code ? `<code>${code}</code>` : label ? `<strong>${label}</strong>` : `<a href="${target}">${link}</a>`);
}

function guideStep({title, body}) {
  return `<li><div>
            <h3>${escape(title)}</h3>
            ${body.map(part => typeof part === 'string' ? `<p>${guideText(part)}</p>`
    : part.command ? commandBox(escape(part.command), 'Type in Pi', ' typed')
      : commandBox(escape(part.prompt), 'Ask Pi', ' typed prompt')).join('\n            ')}
          </div></li>`;
}

function tutorial(guide, entry, assets) {
  const next = guide.next.map(id => guides.find(other => other.id === id));
  const shot = entry.id === webUI ? screenshot(entry.title, {src: assets.preview, alt: previewAlt}, 'Local workspace') : '';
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
        ${shot}
        <section>
          <h2>Try it in Pi</h2>
          <ol class="guide-steps">${guide.steps.map(guideStep).join('')}</ol>
        </section>
      </div>
      <nav class="panel-card more-guides" aria-labelledby="next-heading">
        <h2 id="next-heading">What to try next</h2>
        <div class="more-guides-grid">
          ${next.map(g => `<a href="../${g.id}/index.html">${escape(g.title)}${internalArrow}</a>`).join('')}
        </div>
        <a class="all-guides" href="../../index.html#guides">All ${guides.length} guides ${internalArrow}</a>
      </nav>
    </div>
  </article>
  ${shot ? lightbox() : ''}`;
}

export async function build(verification = '', fetcher, releaseFetcher) {
  const entries = catalog();
  const roam = roamPlugins();
  const snapshot = fetcher && await registrySnapshot(fetcher);
  const released = publishedVersions([...entries, ...roam].map(entry => entry.name), snapshot);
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
    ...plugin, npm: released.get(plugin.name), skills: [],
    commands: released.has(plugin.name) ? ['pi-roam plugin install npm:' + plugin.name] : [],
    image: shot && {src: versionedAsset('images/' + plugin.id + '.png', shot.bytes), alt: shot.alt},
  }));
  const paths = [];
  const toolCount = entries.length + plugins.length;
  function emit(section, path, title, description, body) {
    mkdirSync(join(out, path), {recursive: true});
    writeFileSync(join(out, path, 'index.html'), page(path, title, description, body, verification, assets, section, toolCount));
    paths.push(path);
  }
  emit('Catalog', '', 'Extensions, skills and packages', 'Search Pi coding agent extensions, skills, packages and Pi Roam plugins by task. Find install commands and check agent compatibility.', home(entries, plugins, ranking, assets));
  emit('Pi Roam', 'pi-roam/', 'Pi Roam plugins', 'Browse ' + plugins.length + ' plugins for Pi Roam, the browser workspace for the Pi coding agent, and see how to install each one.', roamPage(plugins, ranking, assets));
  const tools = new Map([...entries, ...plugins].map(entry => [entry.id, entry]));
  for (const entry of tools.values()) {
    const related = (relatedTools[entry.id] ?? []).map(([id, reason]) => {
      if (!tools.has(id)) throw Error(`Unknown related tool ${id} for ${entry.id}`);
      return {...tools.get(id), reason};
    });
    if (noteHeadings[entry.id] && !groupNotes(entry.id, entry.notes).fits) {
      console.warn(`Notes of ${entry.id} changed. Its page shows all of them until you update site/notes.mjs.`);
    }
    emit(entry.type === 'Plugin' ? 'Pi Roam' : 'Catalog', `packages/${entry.id}/`, entry.title, entry.description, detail({...entry, npm: released.get(entry.name)}, related, ranking, assets));
  }
  emit('Other agents', 'agents/', 'Agent compatibility', 'Compare Pi, Oh My Pi and portable skill setup for ' + agents.map(a => a.name).join(', ') + '.', compatibilityPage());
  for (const agent of agents) {
    emit('Other agents', `agents/${agent.id}/`, agent.name + ' skills', agent.intro, agentPage(agent, entries));
  }
  for (const guide of guides) {
    emit('Guides', `guides/${guide.id}/`, guide.title, guide.intro, tutorial(guide, entries.find(e => e.id === guide.pkg), assets));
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
