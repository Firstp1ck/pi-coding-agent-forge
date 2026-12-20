import { execFileSync } from 'node:child_process';
import { mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runCli } from '../../pi-extension-release-npm/release/cli.mjs';
import { runRelease } from '../../pi-extension-release-npm/release/engine.mjs';

const forge = resolve(import.meta.dirname, '../..');

function changes(root, { directory, name, previous }) {
  if (!previous) return ['feat: Add ' + name];
  const git = (...args) => execFileSync('git', args, {
    cwd: root, encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
  const manifest = directory + '/package.json';
  // A local version bump may already have removed the previous version.
  const versions = git('log', '-2', '--format=%H', '-S', '"version": "' + previous + '"', '--', manifest);
  const base = versions.split('\n').find(sha => sha && JSON.parse(git('show', sha + ':' + manifest)).version === previous);
  if (!base) return [];
  const commits = git('log', '--no-merges', '--format=%B%x00', base + '..HEAD', '--', directory);
  const notes = [];
  for (const message of commits.split('\0')) {
    const [subject, ...body] = message.trim().split('\n');
    if (/^(feat|fix|perf)(\([^)]+\))?!?: |^\w+(\([^)]+\))?!: /.test(subject)) notes.push(subject);
    for (const line of body) {
      if (/^BREAKING[ -]CHANGE: .+/.test(line)) notes.push(line.replace('BREAKING-CHANGE:', 'BREAKING CHANGE:'));
    }
  }
  return notes;
}

export async function recordBatch(result) {
  const { report } = result;
  const { root, logDir, mode, records } = report;
  const packages = [];
  for (const record of records) {
    const { name, version, oldVersion, publicNpmIntegrity } = record;
    if (record.status !== 'published' || !record.published || !publicNpmIntegrity || !/^@firstpick\/[a-z0-9-]+$/.test(name)) continue;
    const directory = relative(root, record.directory);
    if (!/^(agent-skills|pi-[a-z0-9-]+)$/.test(directory)) continue;
    packages.push({ directory, name, version, previous: oldVersion, integrity: publicNpmIntegrity });
  }
  if (!packages.length) return;

  const backup = join(logDir, 'forge-batch.json');
  try {
    const batch = { packages, changes: [] };
    const serialize = () => JSON.stringify(batch, null, 2) + '\n';
    await writeFile(backup, serialize(), { flag: 'wx', mode: 0o600 });
    report.forgeBackup = backup;
    const dir = join(root, 'dev/releases');
    if (mode !== 'publish') {
      report.warnings.push('Recovered npm publication. Review ' + backup + ' before adding a Forge release.');
      return;
    }
    await mkdir(dir, { recursive: true });
    if (await realpath(dir) !== dir) throw new Error('Expected a regular dev/releases directory');
    const day = report.finishedAt.slice(0, 10).replaceAll('-', '.');
    let sequence = 1;
    const seen = new Set();
    for (const file of await readdir(dir)) {
      if (!/^\d{4}\.\d{2}\.\d{2}\.\d+\.json$/.test(file)) continue;
      if (file.startsWith(day + '.')) sequence = Math.max(sequence, Number(file.split('.')[3]) + 1);
      const prior = JSON.parse(await readFile(join(dir, file), 'utf8'));
      for (const pkg of prior.packages) seen.add(pkg.name + '@' + pkg.version);
    }
    batch.packages = packages.filter(pkg => !seen.has(pkg.name + '@' + pkg.version));
    if (!batch.packages.length) return;
    batch.changes = [...new Set(batch.packages.flatMap(pkg => changes(root, pkg)))];
    const file = 'dev/releases/' + day + '.' + sequence + '.json';
    await writeFile(join(root, file), serialize(), { flag: 'wx' });
    report.forgeBatch = file;
  } catch (error) {
    report.warnings.push('npm publication verified but Forge batch preparation failed. ' + error.message +
      (report.forgeBackup ? ' Recover from ' + backup : ' Inspect the verified package records.'));
    result.exitCode ||= 1;
    report.exitCode = result.exitCode;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await runCli(process.argv.slice(2), {
    async engine(options) {
      const result = await runRelease(options);
      if (options.root === forge) {
        await recordBatch(result);
        if (result.report.forgeBatch && !process.argv.includes('--json')) {
          process.stderr.write('Review ' + result.report.forgeBatch + ' with the version edits. Adding it to main publishes a GitHub release.\n');
        }
      }
      return result;
    },
  });
}
