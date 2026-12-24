import { existsSync, lstatSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { catalogFromSources, corpora, source, tracked } from './catalog.mjs';

const catalog = catalogFromSources();
const output = join(import.meta.dirname, 'dist');
const marker = join(output, '.forge-generated');
function manual(name, description, body) {
  return [
    '---', 'name: ' + name, 'description: ' + JSON.stringify(description),
    'disable-model-invocation: true', '---', '',
    'Use only on explicit user request. Follow the host permissions and project rules.', '',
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
    } else {
      put(relative, source(file));
    }
  }

  const adapter = 'agent-skills/adapters/' + name + '.md';
  let text;
  if (tracked.has(adapter)) {
    const [description, ...body] = source(adapter).toString().split('\n');
    text = manual(name, description, body.join('\n'));
  } else if (Object.hasOwn(corpora, name)) {
    const description = source(prefix + 'SKILL.md').toString().match(/^description: (.+)$/m)[1];
    const portable = description.replace(/^(Always use|Use automatically)/, 'Use')
      .replace(/ via \w+ tools/, '').replace(/; the user.*$/, '.');
    text = manual(name, portable,
      'Look for the requested documentation in a user-selected local copy or ' + corpora[name] + '.\n\n' +
      source('agent-skills/adapters/local-docs.md').toString());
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
