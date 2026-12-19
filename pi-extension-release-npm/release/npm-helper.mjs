import { spawn } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { clientCommand } from './process.mjs';

const launcher = path.join(os.homedir(), '.local/bin/t3-build');
const WORKER_SCRIPT = fileURLToPath(new URL('./npm-helper-worker.mjs', import.meta.url));

function isRealNpmRoot(npmRoot) {
  if (!npmRoot) return false;
  try {
    const pkgPath = path.join(npmRoot, 'package.json');
    if (!existsSync(pkgPath)) return false;
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
    if (pkg?.name !== 'npm' || typeof pkg.version !== 'string') return false;
    return existsSync(path.join(npmRoot, 'node_modules/libnpmpack/package.json')) &&
      existsSync(path.join(npmRoot, 'node_modules/@npmcli/arborist/package.json')) &&
      existsSync(path.join(npmRoot, 'node_modules/@npmcli/config/package.json'));
  } catch {
    return false;
  }
}

/**
 * Locate the real installed npm root on PATH (never matches synthetic test stubs).
 * Returns null if npm cannot be verified as a standard installation with its internal modules.
 */
export function resolveRealNpmRoot({ platform = process.platform, env = process.env, execPath = process.execPath } = {}) {
  if (env.PI_RELEASE_DISABLE_NPM_HELPER === '1') return null;
  try {
    if (platform === 'win32') {
      const invocation = clientCommand('npm', [], { platform, env, execPath });
      const cli = invocation.args[0];
      const root = path.win32.resolve(path.win32.dirname(realpathSync(cli)), '..');
      return isRealNpmRoot(root) ? root : null;
    }
    const pathValue = env.PATH ?? '';
    for (const dir of pathValue.split(path.delimiter)) {
      if (!dir) continue;
      const candidate = path.join(dir, 'npm');
      if (!existsSync(candidate)) continue;
      const resolved = realpathSync(candidate);
      const root = path.resolve(path.dirname(resolved), '..');
      return isRealNpmRoot(root) ? root : null;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * One long-lived Node helper process that delegates directly to
 * the installed npm's own `@npmcli/config` and `libnpmpack`, eliminating hundreds of
 * repeated CLI startup cycles while preserving fallback to standard `npm` commands.
 */
export class NpmHelper {
  #npmRoot;
  #signal;
  #child = null;
  #rl = null;
  #nextId = 1;
  #pending = new Map();
  #broken = false;
  #closed = false;
  #onAbort;

  constructor(npmRoot, { signal } = {}) {
    // An idle persistent worker would hold the build slot needed by lifecycle commands.
    this.#npmRoot = existsSync(launcher) ? null : npmRoot;
    this.#signal = signal;
    this.#onAbort = () => this.#terminate(Object.assign(new Error('Release cancelled'), { cancelled: true }));
    this.#signal?.addEventListener('abort', this.#onAbort, { once: true });
  }

  get available() {
    return Boolean(this.#npmRoot) && !this.#broken && !this.#closed;
  }

  #ensureStarted() {
    if (this.#child || !this.#npmRoot || this.#broken || this.#closed) return Boolean(this.#child);
    if (this.#signal?.aborted) return false;
    const guarded = existsSync(launcher);
    const args = [WORKER_SCRIPT, this.#npmRoot];
    try {
      const child = spawn(guarded ? launcher : process.execPath, guarded ? [process.execPath, ...args] : args, {
        env: { ...process.env, npm_config_update_notifier: 'false', npm_config_fetch_retries: '0' },
        detached: process.platform !== 'win32',
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      this.#child = child;
      this.#rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
      this.#rl.on('line', line => {
        let message;
        try { message = JSON.parse(line); }
        catch { return; }
        const waiter = this.#pending.get(message.id);
        if (!waiter) return;
        this.#pending.delete(message.id);
        clearTimeout(waiter.timer);
        if (message.ok) waiter.resolve(message.result);
        else waiter.reject(new Error(message.error || 'npm helper operation failed'));
      });
      // Drain stderr so the child never blocks on pipe backpressure.
      child.stderr.resume();
      child.on('error', error => {
        this.#broken = true;
        this.#rejectAll(error);
      });
      child.on('close', () => {
        this.#child = null;
        this.#rl?.close();
        this.#rl = null;
        if (!this.#closed) {
          this.#broken = true;
          this.#rejectAll(new Error('npm helper exited unexpectedly'));
        }
      });
      return true;
    } catch {
      this.#broken = true;
      return false;
    }
  }

  #rejectAll(error) {
    for (const [id, waiter] of this.#pending) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
      this.#pending.delete(id);
    }
  }

  #killChild() {
    const child = this.#child;
    if (!child?.pid) return;
    try {
      if (process.platform !== 'win32') process.kill(-child.pid, 'SIGTERM');
      else child.kill('SIGTERM');
    } catch { /* Already exited. */ }
    const pid = child.pid;
    const timer = setTimeout(() => {
      try {
        if (process.platform !== 'win32') process.kill(-pid, 'SIGKILL');
        else child.kill('SIGKILL');
      } catch { /* Already exited. */ }
    }, 300);
    timer.unref();
  }

  #terminate(error) {
    this.#closed = true;
    this.#rejectAll(error);
    this.#killChild();
  }

  #request(payload, { timeout = 30_000, signal = this.#signal } = {}) {
    if (signal?.aborted) return Promise.reject(Object.assign(new Error('Release cancelled'), { cancelled: true }));
    if (!this.#ensureStarted()) return Promise.reject(new Error('npm helper unavailable'));
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        this.#pending.delete(id);
        clearTimeout(timer);
        signal?.removeEventListener('abort', onReqAbort);
      };
      const onReqAbort = () => {
        cleanup();
        reject(Object.assign(new Error('Release cancelled'), { cancelled: true }));
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`npm helper ${payload.op} timed out`));
      }, timeout);
      signal?.addEventListener('abort', onReqAbort, { once: true });
      this.#pending.set(id, {
        timer,
        resolve: value => { cleanup(); resolve(value); },
        reject: error => { cleanup(); reject(error); },
      });
      try {
        this.#child.stdin.write(`${JSON.stringify({ id, ...payload })}\n`);
      } catch (error) {
        cleanup();
        this.#broken = true;
        reject(error);
      }
    });
  }

  async version(signal) {
    const { version } = await this.#request({ op: 'version' }, { timeout: 15_000, signal });
    return version;
  }

  async resolveRegistry(cwd, scope, signal) {
    const { registry } = await this.#request({ op: 'config', cwd, scope }, { timeout: 30_000, signal });
    return registry;
  }

  async packDirectory(cwd, destination, { filename = 'packed.tgz', signal } = {}) {
    const { filename: out } = await this.#request({ op: 'pack', cwd, destination, filename }, { timeout: 120_000, signal });
    return path.join(destination, out);
  }

  async close() {
    this.#signal?.removeEventListener('abort', this.#onAbort);
    if (this.#closed) return;
    this.#closed = true;
    this.#rejectAll(new Error('npm helper closed'));
    const child = this.#child;
    if (!child) return;
    await new Promise(resolve => {
      let done = false;
      const finish = () => { if (!done) { done = true; clearTimeout(timer); resolve(); } };
      child.once('close', finish);
      try { child.stdin.end(); } catch { /* Ignore closed pipe. */ }
      const timer = setTimeout(() => {
        this.#killChild();
        finish();
      }, 400);
      timer.unref();
    });
  }
}
