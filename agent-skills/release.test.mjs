import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { corpora } from './catalog.mjs';

const root = import.meta.dirname;
const workflow = join(root, '../dev/scripts/release-workflow.sh');
const read = path => readFileSync(path, 'utf8');

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'skills-release-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const repo = join(home, 'repo');
  const cwd = join(repo, 'agent-skills');
  const env = {
    HOME: home, PATH: process.env.PATH, TMPDIR: home, XDG_CACHE_HOME: join(home, 'xdg'),
    npm_config_cache: join(home, 'cache'), npm_config_fetch_retries: '0', npm_config_audit: 'false',
    npm_config_update_notifier: 'false', npm_config_registry: 'http://127.0.0.1:1/',
  };
  const run = (cmd, ...args) => execFileSync(cmd, args, {
    cwd, env, encoding: 'utf8', timeout: 15000, stdio: 'pipe',
  });
  function put(path, text) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  }
  const pkg = 'pi-extension-demo';
  const skill = (name, description = 'Example') => put(pkg + '/skills/' + name + '/SKILL.md',
    '---\nname: ' + name + '\ndescription: ' + description + '\n---\n\nDo the work.\n');
  put(pkg + '/package.json', JSON.stringify({ name: '@firstpick/' + pkg, license: 'MIT', version: '1.0.0' }));
  put(pkg + '/LICENSE', 'MIT');
  put(pkg + '/index.ts', 'export const command = "demo";');
  put('.release-config.json', JSON.stringify({ exclusions: [pkg] }));
  put('agent-skills/adapters/demo.md', 'Test the extension.\n\nUse local tools.');
  const lock = { demo: { source: pkg } };
  for (const name of Object.keys(corpora)) {
    skill(name);
    lock[name] = { source: pkg + '/skills/' + name + '/SKILL.md' };
  }
  put('agent-skills/adapters.lock.json', JSON.stringify(lock));
  for (const file of ['build.mjs', 'catalog.mjs', 'list.mjs', 'scripts/local-docs.py', 'adapters/local-docs.md',
    ...Object.keys(corpora).map(name => 'adapters/' + name + '.md')]) {
    put('agent-skills/' + file, read(join(root, file)));
  }
  const manifest = JSON.parse(read(join(root, 'package.json')));
  put('agent-skills/package.json', JSON.stringify({ ...manifest, version: '0.1.0' }));
  run('git', 'init', '-q', '..');
  const stage = () => run('git', 'add', '--', '../' + pkg, 'adapters', 'scripts', 'adapters.lock.json');
  stage();
  const check = (...args) => run(process.execPath, 'catalog.mjs', ...args);
  check('--accept', ...Object.keys(lock));
  return { cwd, env, home, repo, pkg, run, put, skill, stage, check };
}

test('discovery follows tracked skills and review is explicit and scoped', t => {
  const { cwd, pkg, put, skill, stage, check, run } = fixture(t);
  const build = () => run(process.execPath, 'build.mjs');
  const catalog = () => JSON.parse(read(join(cwd, 'dist/catalog.json')))[pkg];
  skill('added');
  build();
  assert.ok(!catalog().includes('added'));
  stage();
  build();
  assert.ok(catalog().includes('added'));
  skill('added', '"Deprecated: retired"');
  build();
  assert.ok(!catalog().includes('added'));
  put(pkg + '/tests/index.test.ts', 'ignored');
  stage();
  check();
  const wiki = Object.keys(corpora)[0];
  skill(wiki, 'Updated');
  put(pkg + '/index.ts', 'export const command = "renamed";');
  const before = read(join(cwd, 'adapters.lock.json'));
  assert.throws(build, /Review portable adapters/);
  assert.throws(() => check('--accept', 'typo'), /unknown adapter/);
  assert.equal(read(join(cwd, 'adapters.lock.json')), before);
  assert.throws(() => check('--accept', wiki), /demo \(pi-extension-demo\)/);
  check('--accept', 'demo');
  check();
  skill('demo');
  stage();
  assert.throws(build, /duplicate skill/);
});

test('the release workflow compares sibling inputs and blocks stale adapters', async t => {
  const { cwd, home, env, repo, pkg, skill, stage, run, put } = fixture(t);
  skill('normal');
  stage();
  const manifest = JSON.parse(read(join(cwd, 'package.json')));
  const { name, version } = manifest;
  const archive = run('npm', 'pack', '--offline', '--silent', '--pack-destination', home).trim().split('\n').at(-1);
  const bytes = readFileSync(join(home, archive));
  const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64');
  const writes = [];
  let published = false;
  const server = createServer((request, response) => {
    if (request.method !== 'GET') writes.push(request.method);
    if (request.url === '/package.tgz') return response.end(bytes);
    response.setHeader('Content-Type', 'application/json');
    if (!published) return response.writeHead(404).end('{"error":"Not found"}');
    const dist = { integrity, tarball: env.npm_config_registry + 'package.tgz' };
    const latest = { name, version, dist };
    const path = decodeURIComponent(request.url);
    if (path === '/' + name + '/latest') return response.end(JSON.stringify(latest));
    if (path === '/' + name) return response.end(JSON.stringify({
      name, 'dist-tags': { latest: version }, versions: { [version]: latest },
    }));
    response.writeHead(404).end('{"error":"Not found"}');
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  env.npm_config_registry = 'http://127.0.0.1:' + server.address().port + '/';
  const report = join(home, 'report.json');
  async function plan(failure = false) {
    const command = promisify(execFile)(workflow, ['--root', repo, '--plan', '--all', '--json', '--report', report],
      { cwd, env, timeout: 30000 });
    if (failure) await assert.rejects(command);
    else await command;
    const records = JSON.parse(read(report)).records;
    assert.equal(records.find(item => item.target === pkg).status, 'skipped');
    return records.find(item => item.target === 'agent-skills');
  }
  const first = await plan();
  assert.equal(first.action, 'publish-first');
  assert.equal(first.status, 'ready');
  assert.equal(first.version, version);
  published = true;
  assert.equal((await plan()).status, 'unchanged');
  skill('normal', 'Updated');
  const changed = await plan();
  assert.equal(changed.status, 'ready');
  assert.equal(changed.action, 'publish-update');
  assert.equal(changed.version, '0.1.1');
  assert.equal(changed.published, false);
  assert.equal(JSON.parse(read(join(cwd, 'package.json'))).version, version);
  assert.doesNotMatch(read(join(cwd, 'dist/skills/normal/SKILL.md')), /Updated/);
  put(pkg + '/index.ts', 'export const change = true;');
  env.npm_config_ignore_scripts = 'true';
  const blocked = await plan(true);
  assert.equal(blocked.status, 'failed');
  assert.match(read(blocked.logPath), /Review portable adapters/);
  assert.deepEqual(writes, []);
});
