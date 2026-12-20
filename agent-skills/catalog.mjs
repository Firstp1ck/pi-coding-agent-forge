import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
export const tracked = new Set(execFileSync('git', ['ls-files', '-z', '--', 'pi-*', 'agent-skills/adapters', 'agent-skills/search.mjs', 'agent-skills/adapters.lock.json',
  'dev/videos/explainer-video-sample/sheet.png'], {
  cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
}).split('\0'));

// Only distribute tracked resources. Development checkouts can hold local
// registries, reports, virtual environments and private test inputs.
export function source(file) {
  const path = join(root, file);
  if (!tracked.has(file) || realpathSync(path) !== path || !lstatSync(path).isFile()) {
    throw new Error('Expected a tracked regular file: ' + file);
  }
  return readFileSync(path);
}

export const corpora = {
  'arch-linux-local': '/usr/share/doc/arch-wiki/html/en/ (arch-wiki-docs). Check the distribution first and consult references/arch-based-distros.md for derivatives',
  'hyprland-local': '~/.hyprwiki/content/ (Hyprland Wiki). Check the installed compositor version before applying configuration examples',
  'nixos-local': '~/.nixoswiki/ (nix.dev for tutorials, nixpkgs for options, Nix for the language). Check references/source-map.md',
  'quickshell-local': 'QUICKSHELL_DOCS_PATH or ~/.quickshell-docs and its .offline snapshot. Match Quickshell and Qt versions separately and check member ownership, signals and lifecycle',
  'raspberrypi-local': '~/.raspberrypiwiki/documentation/asciidoc/ (Raspberry Pi Documentation). Match the board, OS release and boot layout before suggesting changes',
};

const lockfile = 'agent-skills/adapters.lock.json';
const nativeOnly = new Set(['docx-editor', 'workbook-editor']);
const packagePattern = /^pi-(?:extension|package|skill)-[a-z0-9-]+$/;

function publicPackage(pkg) {
  if (!packagePattern.test(pkg)) return false;
  const manifest = JSON.parse(source(pkg + '/package.json'));
  if (manifest.private) return false;
  if (!manifest.name?.startsWith('@firstpick/') || !['Apache-2.0', 'MIT'].includes(manifest.license)) {
    throw new Error('Review package identity and license before bundling ' + pkg);
  }
  return true;
}

function discover() {
  const owners = new Map();
  for (const file of tracked) {
    const match = /^([^/]+)\/skills\/([^/]+)\/SKILL\.md$/.exec(file);
    if (!match) continue;
    const [, pkg, name] = match;
    if (!publicPackage(pkg) || nativeOnly.has(name) || name === 'summary-prompt') continue;
    const header = source(file).toString().split('\n---\n', 1)[0];
    if (/^description:[ \t]*["']?Deprecated\b/m.test(header)) continue;
    if (owners.has(name)) throw new Error('Duplicate skill ' + name + ' in ' + owners.get(name) + ' and ' + pkg);
    owners.set(name, pkg);
  }
  return owners;
}

// A replacement skill tracks its original instructions. Standalone workflows
// depend on extension behavior, so cover user docs and runtime code as well.
function fingerprint(input) {
  const hash = createHash('sha256');
  if (input.endsWith('/SKILL.md')) {
    hash.update(source(input));
    // The top-level OMP copies are generated from the nested Pi skills.
    if (input.startsWith('pi-package-skill-lifecycle/')) {
      const [, , name] = input.split('/');
      hash.update(source('pi-package-skill-lifecycle/vendor/pi-skill-' + name + '/skills/' + name + '/SKILL.md'));
    }
    return hash.digest('hex');
  }
  for (const path of tracked) {
    if (!path.startsWith(input + '/')) continue;
    const file = path.slice(input.length + 1);
    if (/(^|\/)(tests?|fixtures|vendor|node_modules)\/|\.(test|spec)\./.test(file)) continue;
    if (!/^(README|TECHNICAL)\.md$|\.(?:[cm]?[jt]s|py|sh)$/.test(file)) continue;
    hash.update(file).update('\0').update(createHash('sha256').update(source(path)).digest());
  }
  return hash.digest('hex');
}

export function catalogFromSources(accept = []) {
  const owners = discover();
  const lock = JSON.parse(source(lockfile));
  const adapters = new Set(Object.keys(corpora));
  for (const file of tracked) {
    const match = /^agent-skills\/adapters\/([^/]+)\.md$/.exec(file);
    if (match && match[1] !== 'local-docs') adapters.add(match[1]);
  }
  for (const name of [...Object.keys(lock), ...accept]) {
    if (!adapters.has(name)) throw new Error('Missing or unknown adapter: ' + name);
  }
  const stale = [];
  for (const name of adapters) {
    const entry = lock[name];
    if (!entry?.source) throw new Error('Add an adapter source to ' + lockfile + ' for ' + name);
    const pkg = entry.source.split('/')[0];
    if (entry.source === pkg) {
      if (!publicPackage(pkg) || owners.has(name)) throw new Error('Invalid extension or duplicate skill: ' + name);
      owners.set(name, pkg);
    } else if (entry.source !== owners.get(name) + '/skills/' + name + '/SKILL.md') {
      throw new Error('Missing or moved adapter source: ' + entry.source);
    }
    const current = fingerprint(entry.source);
    if (accept.includes(name)) entry.sha256 = current;
    if (entry.sha256 !== current) stale.push(name + ' (' + entry.source + ')');
  }
  if (accept.length) {
    writeFileSync(join(root, lockfile), JSON.stringify(lock, null, 2) + '\n');
    console.log('Recorded review for ' + accept.join(', '));
  }
  if (stale.length) {
    throw new Error('Review portable adapters for changed sources: ' + stale.join(', ') +
      '. After review, run npm run adapters:accept -- <name> in agent-skills.');
  }
  const catalog = {};
  for (const name of [...owners.keys()].sort()) {
    if (!/^([a-z0-9]+-)*[a-z0-9]+$/.test(name) || name.length > 64) throw new Error('Invalid skill name: ' + name);
    (catalog[owners.get(name)] ??= []).push(name);
  }
  return Object.fromEntries(Object.keys(catalog).sort().map(pkg => [pkg, catalog[pkg]]));
}

if (import.meta.main) {
  const [flag, ...names] = process.argv.slice(2);
  if (flag !== undefined && (flag !== '--accept' || !names.length)) throw new Error('Expected --accept <name> ...');
  const catalog = catalogFromSources(names);
  console.log(Object.values(catalog).flat().length + ' skills from ' + Object.keys(catalog).length + ' packages');
}
