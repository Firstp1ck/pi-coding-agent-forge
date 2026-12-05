import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import readline from 'node:readline';

const npmRoot = process.argv[2];
if (!npmRoot) {
  process.stderr.write('Missing npm root argument\n');
  process.exit(2);
}

const npmReq = createRequire(path.join(npmRoot, 'package.json'));
const npmPkg = npmReq('./package.json');
const libpack = npmReq('libnpmpack');
const Arborist = npmReq('@npmcli/arborist');
const Config = npmReq('@npmcli/config');
const definitions = npmReq('@npmcli/config/lib/definitions');

function reply(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

async function handle(request) {
  if (request.op === 'version') {
    if (typeof npmPkg?.version !== 'string' || !npmPkg.version) throw new Error('Invalid npm version');
    return { version: npmPkg.version };
  }
  if (request.op === 'config') {
    const cfg = new Config({
      npmPath: npmRoot,
      definitions: definitions.definitions,
      shorthands: definitions.shorthands,
      flatten: definitions.flatten,
      argv: ['node', 'npm'],
      env: process.env,
      cwd: request.cwd,
    });
    await cfg.load();
    const scoped = request.scope ? cfg.get(request.scope) : undefined;
    const registry = scoped ?? cfg.get('registry') ?? null;
    return { registry };
  }
  if (request.op === 'pack') {
    const bytes = await libpack(request.cwd, {
      Arborist,
      ignoreScripts: true,
      prefix: request.cwd,
    });
    await mkdir(request.destination, { recursive: true });
    const filename = request.filename || 'packed.tgz';
    await writeFile(path.join(request.destination, filename), bytes, { mode: 0o600 });
    return { filename };
  }
  throw new Error(`Unknown helper operation: ${request.op}`);
}

const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
let active = 0;
let closed = false;

function maybeExit() {
  if (closed && active === 0) process.exit(0);
}

input.on('line', line => {
  if (!line.trim()) return;
  let request;
  try { request = JSON.parse(line); }
  catch { return; }
  active++;
  handle(request).then(
    result => reply({ id: request.id, ok: true, result }),
    error => reply({ id: request.id, ok: false, error: error?.message ?? String(error) }),
  ).finally(() => {
    active--;
    maybeExit();
  });
});

input.on('close', () => {
  closed = true;
  maybeExit();
});
