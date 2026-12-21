import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { catalogFromSources, tracked } from './catalog.mjs';

const catalog = catalogFromSources();

const root = import.meta.dirname;
const expected = Object.values(catalog).flat().sort();
const read = path => readFileSync(path, 'utf8');
const cli = join(root, 'node_modules/skills/bin/cli.mjs');
const agents = ['-a', 'codex', 'claude-code', 'antigravity', 'github-copilot', 'cursor', 'opencode', 'cline', 'kiro-cli', 'qwen-code'];
const source = '@firstpick/agent-skills';

test('catalog accounts for the source skills without vendor and template duplicates', () => {
  const excluded = new Set(['docx-editor', 'workbook-editor', 'summary-prompt']);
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

test('an npm consumer can inspect and selectively sync without a Pi install', t => {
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
