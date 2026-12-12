import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import catalog from './catalog.json' with { type: 'json' };

const root = resolve(import.meta.dirname, '..');
const output = join(import.meta.dirname, 'dist');
const marker = join(output, '.forge-generated');
const tracked = new Set(execFileSync('git', ['ls-files', '-z', '--', 'pi-*', 'agent-skills/adapters', 'agent-skills/search.mjs'], {
  cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
}).split('\0'));

// Only distribute tracked resources. Development checkouts can hold local
// registries, reports, virtual environments and private test inputs.
function source(file) {
  const path = join(root, file);
  if (!tracked.has(file) || realpathSync(path) !== path || !lstatSync(path).isFile()) {
    throw new Error('Expected a tracked regular file: ' + file);
  }
  return readFileSync(path);
}

function manual(name, description, body) {
  return [
    '---', 'name: ' + name, 'description: ' + JSON.stringify(description),
    'disable-model-invocation: true', '---', '',
    'Use only on explicit user request. Follow the host permissions and project rules.', '',
    body.trim(), '',
  ].join('\n');
}

const corpora = {
  'arch-linux-local': '/usr/share/doc/arch-wiki/html/en/ (arch-wiki-docs). Check the distribution first and consult references/arch-based-distros.md for derivatives',
  'hyprland-local': '~/.hyprwiki/content/ (Hyprland Wiki). Check the installed compositor version before applying configuration examples',
  'nixos-local': '~/.nixoswiki/ (nix.dev for tutorials, nixpkgs for options, Nix for the language). Check references/source-map.md',
  'quickshell-local': 'QUICKSHELL_DOCS_PATH or ~/.quickshell-docs and its .offline snapshot. Match Quickshell and Qt versions separately and check member ownership, signals and lifecycle',
  'raspberrypi-local': '~/.raspberrypiwiki/documentation/asciidoc/ (Raspberry Pi Documentation). Match the board, OS release and boot layout before suggesting changes',
};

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
    } else {
      put(relative, source(file));
    }
  }

  const adapter = 'agent-skills/adapters/' + name + '.md';
  let text;
  if (tracked.has(adapter)) {
    const [description, ...body] = source(adapter).toString().split('\n');
    text = manual(name, description, body.join('\n'));
  } else if (corpora[name]) {
    const description = source(prefix + 'SKILL.md').toString().match(/^description: (.+)$/m)[1];
    const portable = description.replace(/^(Always use|Use automatically)/, 'Use')
      .replace(/ via \w+ tools/, '').replace(/; the user.*$/, '.');
    text = manual(name, portable,
      'Look for the requested documentation in a user-selected local copy or ' + corpora[name] + '.\n\n' +
      source('agent-skills/adapters/local-docs.md').toString());
  } else {
    text = source(prefix + 'SKILL.md').toString();
  }

  if (name === 'vulnerability-scanner') {
    text = text.replace('../workspace-devops/MEMORY.md', 'the approved local software inventory');
  }
  if (pkg === 'pi-package-prompts-agent-memory') {
    text = text.replaceAll('Pi memory', 'agent memory').replaceAll('~/.pi/agent/', '<memory-root>/')
      .replace('\n---\n', '\n---\n\nUse only on explicit request. Resolve <memory-root> to the private directory the user selected for MEMORY.md and memory/. Ask if unknown. Never assume a Pi installation, access another agent’s store by default or activate a rule automatically.\n');
  }
  if (pkg === 'pi-package-learnings' && name !== 'ret-learnings') {
    for (const script of ['sync-learnings.py', 'summarize-learnings.py']) {
      put('scripts/' + script, source(pkg + '/scripts/' + script));
    }
  }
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
      // The upstream default would resolve outside a copied skill and could
      // pick up an unrelated project's .env. Require an explicit file here.
      const helper = 'scripts/environments.py';
      const script = source(prefix + helper).toString();
      if (!script.includes("type=Path, default=DEFAULT_FILE")) throw new Error('Check registry argument');
      put(helper, script.replace('type=Path, default=DEFAULT_FILE', 'type=Path, required=True'));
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

function privateRegistry(text) {
  return text.replace(/the default registry is .*?above this skill\./, 'always choose a private registry outside the project and package.')
    .replace(/The default registry is .*?package installation\./, 'Use an explicit private registry outside the project and package.')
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
for (const [pkg, names] of Object.entries(catalog)) {
  for (const name of names) {
    if (!/^([a-z0-9]+-)*[a-z0-9]+$/.test(name) || name.length > 64) throw new Error('Invalid skill name: ' + name);
    build(pkg, name);
  }
}
