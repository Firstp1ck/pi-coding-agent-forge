import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { artifact, equalArtifacts } from '../release/artifact.mjs';
import { NpmHelper, resolveRealNpmRoot } from '../release/npm-helper.mjs';
import { command, jsonOutput } from '../release/process.mjs';

await test('resolveRealNpmRoot skips synthetic PATH stubs and honors PI_RELEASE_DISABLE_NPM_HELPER', async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'release-npm-helper-stub-'));
  try {
    const bin = path.join(temporary, 'bin');
    await mkdir(bin);
    await writeFile(path.join(bin, 'npm'), '#!/usr/bin/env node\nprocess.exit(0);\n');
    await chmod(path.join(bin, 'npm'), 0o755);
    assert.equal(resolveRealNpmRoot({ env: { PATH: `${bin}${path.delimiter}${process.env.PATH}` } }), null);
    assert.equal(resolveRealNpmRoot({ env: { ...process.env, PI_RELEASE_DISABLE_NPM_HELPER: '1' } }), null);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

await test('NpmHelper matches real npm version, scoped .npmrc config, and offline pack artifacts', async t => {
  const npmRoot = resolveRealNpmRoot();
  if (!npmRoot) {
    t.skip('Real npm installation with internal modules not available on PATH');
    return;
  }
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'release-npm-helper-live-'));
  const helper = new NpmHelper(npmRoot);
  try {
    if (!helper.available) {
      assert.notEqual(process.env.RELEASE_TEST_HELPER_RETRY, '1', 'npm helper still unavailable in the isolated test');
      // A launcher disables the persistent helper. Isolate this comparison from it once.
      const env = { ...process.env, HOME: temporary, USERPROFILE: temporary, RELEASE_TEST_HELPER_RETRY: '1' };
      delete env.PI_RELEASE_LAUNCHER;
      delete env.NODE_TEST_CONTEXT;
      const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', '--test-name-pattern=^NpmHelper matches real npm', fileURLToPath(import.meta.url)], {
        env, encoding: 'utf8', timeout: 20_000,
      });
      assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
      assert.match(result.stdout, /# pass 1\b/);
      return;
    }
    const pkgDir = path.join(temporary, 'pkg');
    const cliOut = path.join(temporary, 'cli-out');
    const helperOut = path.join(temporary, 'helper-out');
    const logPath = path.join(temporary, 'cmd.log');
    await mkdir(path.join(pkgDir, 'bin'), { recursive: true });
    await writeFile(path.join(pkgDir, 'package.json'), JSON.stringify({
      name: '@helper-test/sample',
      version: '1.2.3',
      bin: { sample: './bin/cli.mjs' },
      files: ['index.js', 'bin/cli.mjs', 'data.bin'],
    }, null, 2));
    await writeFile(path.join(pkgDir, 'index.js'), 'export const answer = 42;\n');
    await writeFile(path.join(pkgDir, 'bin/cli.mjs'), '#!/usr/bin/env node\nconsole.log(42);\n', { mode: 0o755 });
    await writeFile(path.join(pkgDir, 'data.bin'), Buffer.from([0, 1, 255, 128]));
    await writeFile(path.join(pkgDir, 'ignored.txt'), 'should not be packed');
    await writeFile(path.join(pkgDir, '.npmrc'), 'registry=https://default.helper.test/\n@helper-test:registry=https://scoped.helper.test/\n');

    const cliVersion = (await command('npm', ['--version'], { cwd: pkgDir, logPath })).stdout.trim();
    assert.equal(await helper.version(), cliVersion);
    assert.equal(await helper.resolveRegistry(pkgDir, '@helper-test:registry'), 'https://scoped.helper.test/');
    assert.equal(await helper.resolveRegistry(pkgDir, '@other:registry'), 'https://default.helper.test/');

    await mkdir(cliOut, { recursive: true });
    const packResult = await command('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', cliOut], { cwd: pkgDir, logPath });
    const parsed = jsonOutput(packResult.stdout);
    const report = Array.isArray(parsed) ? parsed[0] : parsed.filename ? parsed : Object.values(parsed).find(value => value?.filename);
    const cliArtifact = await artifact(path.join(cliOut, report.filename));

    const helperTarball = await helper.packDirectory(pkgDir, helperOut);
    const helperArtifact = await artifact(helperTarball);
    assert.equal(equalArtifacts(cliArtifact, helperArtifact), true);
  } finally {
    await helper.close();
    await rm(temporary, { recursive: true, force: true });
  }
});

await test('a persistent npm helper does not block guarded lifecycle commands', { skip: process.platform !== 'linux' }, async t => {
  const npmRoot = resolveRealNpmRoot();
  if (!npmRoot) return t.skip('Real npm installation unavailable');
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'release-npm-helper-lane-'));
  try {
    const bin = path.join(temporary, '.local/bin');
    await mkdir(bin, { recursive: true });
    await writeFile(path.join(bin, 'build-limiter'), '#!/bin/sh\nexec flock -w 2 "$HOME/build.lock" "$@"\n', { mode: 0o755 });
    const script = `
      import assert from 'node:assert/strict';
      import { NpmHelper } from ${JSON.stringify(new URL('../release/npm-helper.mjs', import.meta.url).href)};
      import { command } from ${JSON.stringify(new URL('../release/process.mjs', import.meta.url).href)};
      const helper = new NpmHelper(process.env.RELEASE_TEST_NPM_ROOT);
      try {
        if (helper.available) await helper.version();
        const result = await command(process.execPath, ['-e', 'console.log("hook completed")'], {
          cwd: process.env.HOME, logPath: process.env.HOME + '/hook.log', timeout: 1000,
        });
        assert.equal(result.stdout.trim(), 'hook completed');
        assert.equal(helper.available, false);
      } finally { await helper.close(); }
    `;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, HOME: temporary, USERPROFILE: temporary, PI_RELEASE_LAUNCHER: path.join(bin, 'build-limiter'), RELEASE_TEST_NPM_ROOT: npmRoot },
      encoding: 'utf8', timeout: 10_000,
    });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});
