import { existsSync, lstatSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { catalogFromSources, corpora, source, tracked } from './catalog.mjs';

const catalog = catalogFromSources();
const output = join(import.meta.dirname, 'dist');
const marker = join(output, '.forge-generated');
function adaptedSkill(name, description, body, { explicitOnly = true } = {}) {
  return [
    '---', 'name: ' + name, 'description: ' + JSON.stringify(description),
    ...(explicitOnly ? ['disable-model-invocation: true'] : []), '---', '',
    (explicitOnly ? 'Use only on explicit user request. ' : '') + 'Follow the host permissions and project rules.', '',
    body.trim(), '',
  ].join('\n');
}

function build(pkg, name) {
  const prefix = pkg + '/skills/' + name + '/';
  const dir = join(output, 'skills', name);
  mkdirSync(dir);
  function put(file, data) {
    const target = join(dir, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, data);
  }
  put('LICENSE', source(pkg + '/LICENSE'));
  for (const file of tracked) {
    if (!file.startsWith(prefix)) continue;
    const relative = file.slice(prefix.length);
    if (relative === 'SKILL.md' || relative.startsWith('tests/')) continue;
    if (relative.split('/').some(part => part.startsWith('.') || part === 'node_modules')) {
      throw new Error('Unexpected skill resource: ' + file);
    }
    if (name === 'skill-creator' && relative.startsWith('scripts/')) continue;
    if (name === 'repo-explorer' && /benchmark|effectiveness|refresh_repo/.test(relative)) continue;
    if (relative === 'references/writing-great-skills/GLOSSARY.md') {
      put(relative, source(file).toString().replace('](SKILL.md)', '](guide.md)'));
    } else if (relative.endsWith('/SKILL.md')) {
      // An authoring reference must never become a second installable skill.
      put(relative.replace(/SKILL\.md$/, 'guide.md'), source(file));
    } else if (Object.hasOwn(corpora, name)) {
      put(relative, onlineFirst(file, source(file).toString()));
    } else {
      put(relative, source(file));
    }
  }

  const adapter = 'agent-skills/adapters/' + name + '.md';
  let text;
  if (Object.hasOwn(corpora, name)) {
    const [description, ...body] = source(adapter).toString().split('\n');
    const parts = body.join('\n').split('\n---\n');
    if (parts.length !== 3) throw new Error('Expected target, local copy and safety parts in ' + adapter);
    const [target, localCopy, rest] = parts.map(part => part.trim());
    const workflow = source('agent-skills/adapters/local-docs.md').toString().trim()
      .replace('--topic TOPIC', () => '--topic ' + corpora[name])
      .replace('LOCAL_COPY', () => localCopy);
    text = adaptedSkill(name, description, [target, workflow, rest].join('\n\n'), { explicitOnly: false });
    put('agents/openai.yaml', 'policy:\n  allow_implicit_invocation: true\n');
    put('scripts/local-docs.py', source('agent-skills/scripts/local-docs.py'));
  } else if (tracked.has(adapter)) {
    const [description, ...body] = source(adapter).toString().split('\n');
    text = adaptedSkill(name, description, body.join('\n'));
  } else {
    text = source(prefix + 'SKILL.md').toString();
  }

  if (pkg === 'pi-package-prompts-agent-memory') {
    text = text.replaceAll('Pi memory', 'agent memory')
      .replaceAll('(in Pi, `$PI_CODING_AGENT_DIR` or `~/.pi/agent/`; ask if unknown)', '(ask if unknown)')
      .replaceAll('~/.pi/agent/', '<memory-root>/')
      .replace('\n---\n', '\n---\n\nUse only on explicit request. Resolve <memory-root> to the private directory the user selected for MEMORY.md and memory/. Ask if unknown. Never assume a Pi installation, access another agent’s store by default or activate a rule automatically.\n');
  }
  if (pkg === 'pi-package-learnings' && name !== 'ret-learnings') {
    for (const script of ['sync-learnings.py', 'summarize-learnings.py']) {
      put('scripts/' + script, source(pkg + '/scripts/' + script));
    }
  }
  // Portable skills carry their shared files, so the advice for linked package installs would mislead.
  text = text.replace(/\n+Files under `\.\.\/\.\.\/` belong to this skill's package\.[^\n]*\n/, '\n');
  if (pkg === 'pi-package-writer') {
    text = text.replaceAll('../../references/', 'references/')
      .replace('../writer-beginner/SKILL.md', 'references/beginner-guide.md');
    for (const file of tracked) {
      if (file.startsWith(pkg + '/references/')) put(file.slice(pkg.length + 1), source(file));
    }
  }
  if (name === 'brave-search') put('scripts/search.mjs', source('agent-skills/search.mjs'));
  if (name === 'code-quality' || name === 't3-environment-setup') {
    text = text.replaceAll('../../TECHNICAL.md', 'TECHNICAL.md').replaceAll('../../DEVELOPMENT.md', 'DEVELOPMENT.md');
    for (const doc of ['README.md', 'TECHNICAL.md', 'DEVELOPMENT.md']) {
      let content = source(pkg + '/' + doc).toString().replaceAll('](skills/' + name + '/', '](');
      if (name === 't3-environment-setup') content = privateRegistry(content);
      put(doc, content);
    }
    if (name === 't3-environment-setup') {
      text = privateRegistry(text);
      const regRef = 'references/registry.md';
      put(regRef, privateRegistry(source(prefix + regRef).toString()));
      // The upstream default would resolve outside a copied skill and could
      // pick up an unrelated project's .env. Require an explicit file here.
      const helper = 'scripts/environments.py';
      const script = source(prefix + helper).toString();
      if (!script.includes("type=Path, default=DEFAULT_FILE") || !script.includes("LEGACY_FILE = legacy_package_file()")) {
        throw new Error('Check registry argument');
      }
      put(
        helper,
        script
          .replace('type=Path, default=DEFAULT_FILE', 'type=Path, required=True')
          .replace('LEGACY_FILE = legacy_package_file()', 'LEGACY_FILE = None')
      );
    }
  }
  if (!text.startsWith('---\nname: ' + name + '\n') || !/^description: .+/m.test(text)) {
    throw new Error('Invalid skill header for ' + prefix);
  }
  if (/^disable-model-invocation: true$/m.test(text) && !existsSync(join(dir, 'agents/openai.yaml'))) {
    put('agents/openai.yaml', 'policy:\n  allow_implicit_invocation: false\n');
  }
  put('SKILL.md', text);
}

// The original references assume Pi's lookup tools and local-first order. Adapt
// those statements in the portable copy and stop the build when new ones appear.
function onlineFirst(file, text) {
  const adapted = text
    .replace(/^- Use local ArchWiki first for Arch Linux questions and cite exact local files\.$/m,
      '- Follow the lookup order in SKILL.md: the official online ArchWiki first, or only the local copy when the user asks for offline work. Cite the page and heading.')
    .replace(/^- Use local NixOS\/Nix documentation first and cite exact local files\/sections\.$/m,
      '- Follow the lookup order in SKILL.md: the official online manuals for the target version first, or only the local copy when the user asks for offline work. Cite the page and heading.')
    .replace(/^- Fall back to official online (?:ArchWiki|NixOS\/Nix docs) only when local docs are missing, stale, or insufficient\.$/m,
      '- Fall back to the local copy when the online source is unavailable or does not cover the target.')
    .replace('1. Local docs from `~/.nixoswiki` via `nixoswiki_*` tools.', '1. Official documentation for the target version, from the source that the lookup order in SKILL.md selects.')
    .replace(/^4\. Online official docs only when local docs are insufficient\.\n/m, '')
    .replace('2. Search local docs using', '2. Follow the lookup order in SKILL.md, including offline requests. Search the source it selects using')
    .replace('from one or more official local sources', 'from that source')
    // These commands can write flake.lock unless told not to.
    .replace(/\bnix flake check --no-build(?! --no-write)/g, '$& --no-write-lock-file')
    .replace(/^(nix (?:eval|path-info)) (?=\.#)/gm, '$1 --no-write-lock-file ')
    .replace(/`(nix (?:eval|path-info))`/g, '`$1 --no-write-lock-file`')
    .replace('answer from local docs and project files', 'answer from the documentation and project files')
    .replace('- Cite local docs as `<path> — <section>`.', '- Cite the official URL and heading, or the local path and heading.')
    .replace(/^The `(?:archwiki|nixoswiki)_search` tool expands [^\n]+\n\n(?:This file is generated[^\n]*\nRun [^\n]*\n|Keep this file aligned[^\n]*\n)/m,
      'Related terms for web searches and for the local lookup. Search for one term at a time.\n')
    .replace(/^# Local (?=ArchWiki|NixOS)/m, '# ')
    .replaceAll('Cite local ArchWiki files/sections', 'Cite the ArchWiki page and section')
    .replaceAll('local ArchWiki', 'ArchWiki');
  const leftover = /\b(?:archwiki|hyprwiki|nixoswiki|raspberrypi_wiki|quickshell_wiki)_|\blocal (?:ArchWiki|docs|documentation|sources|NixOS)\b|index\.ts|npm run|only when local/i.exec(adapted);
  if (leftover) throw new Error('Adapt Pi-only or local-first text in ' + file + ': ' + leftover[0]);
  const unlocked = (adapted.match(/^nix (?:flake|eval|path-info) .*|`nix (?:flake (?:check|metadata|show)|eval|path-info)[^`]*`/gm) ?? [])
    .find(command => !command.includes('--no-write-lock-file'));
  if (unlocked) throw new Error('Add --no-write-lock-file in ' + file + ': ' + unlocked);
  return adapted;
}

function privateRegistry(text) {
  return text
    .replace(/The default registry lives in the user's config directory \([^)]+\), or pass `--env-file PATH` before the subcommand/, 'Always pass `--env-file /path/to/private/.env` before the subcommand to select a private registry outside the project and package')
    .replace(/The default registry lives in your user configuration directory \([^)]+\)\./, 'Always pass `--env-file /path/to/private/.env` before the subcommand to select a private registry outside the project and package.')
    .replace(/Default location: [^\n]+\n/, 'Always pass `--env-file /path/to/private/.env` before the subcommand to select a private registry outside the project and package.\n')
    .replace(/\(stored by default at [^\n)]+\)/, '(pass `--env-file /path/to/private/.env` to choose a private registry file outside the project and package)')
    .replace(/By default the helper reads and writes the user configuration directory [^\n]+\. Start a new harness session/, 'In portable installs, always pass `--env-file /path/to/private/.env` before the subcommand. Start a new harness session')
    .replace('python3 scripts/environments.py --env-file /path/to/private/.env list\n', '')
    .replaceAll('scripts/environments.py ', 'scripts/environments.py --env-file /path/to/private/.env ');
}

if (existsSync(output)) {
  if (lstatSync(output).isSymbolicLink() || !existsSync(marker)) throw new Error('Unmanaged directory: ' + output);
  rmSync(output, { recursive: true });
}
mkdirSync(output);
writeFileSync(marker, '');
mkdirSync(join(output, 'skills'));
writeFileSync(join(output, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n');
for (const [pkg, names] of Object.entries(catalog)) {
  for (const name of names) build(pkg, name);
}
