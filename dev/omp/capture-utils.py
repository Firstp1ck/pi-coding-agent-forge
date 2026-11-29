"""Capture a real /tools interaction with the local pi-utils OMP adapter."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import pty
import select
import shutil
import signal
import struct
import subprocess
import tempfile
import termios
import time

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--out', type=Path, required=True)
args = parser.parse_args()
root = Path(__file__).resolve().parents[2]
out = args.out.resolve()
out.mkdir(parents=True, exist_ok=True)
(out / 'consumer-result.json').unlink(missing_ok=True)
scratch = Path(tempfile.mkdtemp(prefix='omp-utils-capture-'))
home, work = scratch / 'home', scratch / 'work'
home.mkdir()
work.mkdir()
utils, consumer = work / 'pi-utils', work / 'pi-extension-tools'
for source, target in [(root / 'pi-utils', utils), (root / 'pi-extension-tools', consumer)]:
    shutil.copytree(source, target, ignore=shutil.ignore_patterns('node_modules'))
source = consumer / 'index.ts'
source.write_text(source.read_text().replace('@firstpick/pi-utils/scoped-resource-command', '@firstpick/pi-utils/omp/scoped-resource-command').replace('commandName: "tools"', 'commandName: "fixture-tools"'))
(work / 'node_modules/@firstpick').mkdir(parents=True)
(work / 'node_modules/@firstpick/pi-utils').symlink_to(utils, target_is_directory=True)
observer = work / 'evidence.ts'
observer.write_text('''import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
export default function(pi) {
  pi.on("session_start", (_event, ctx) => ctx.ui.notify("Utility fixture ready", "info"));
  pi.registerCommand("utils-evidence", { description: "Verify fixture tool selection", handler: async (_args, ctx) => {
    try {
      const active = pi.getActiveTools().sort();
      const entry = ctx.sessionManager.getBranch().filter(e => e.type === "custom" && e.customType === "webui-tools-config").at(-1);
      assert.deepEqual(active, ["read", "report_issue"]);
      assert.deepEqual(entry.data.enabledTools, ["read"]);
      writeFileSync(process.env.OMP_UTILS_RESULT, JSON.stringify({ok:true, activeTools:active, sessionEntry:entry.data}, null, 2));
      ctx.ui.notify("UTILITY_SELECTION_OK: read selected; session entry saved; OMP ambient report_issue retained", "info");
    } catch (error) {
      writeFileSync(process.env.OMP_UTILS_RESULT, JSON.stringify({ok:false,error:String(error)}));
      ctx.ui.notify(String(error), "error");
    }
  }});
  pi.registerCommand("utils-exit", { description: "Exit disposable utility fixture", handler: async (_args, ctx) => ctx.shutdown() });
}
''')
env = {'HOME': str(home), 'PATH': os.environ['PATH'], 'TMPDIR': os.environ['TMPDIR'],
       'XDG_CONFIG_HOME': str(home / '.config'), 'XDG_CACHE_HOME': str(home / '.cache'),
       'XDG_DATA_HOME': str(home / '.local/share'), 'TERM': 'xterm-256color', 'COLORTERM': 'truecolor', 'LANG': 'C.UTF-8',
       'OMP_UTILS_RESULT': str(out / 'consumer-result.json'), 'OMP_SKIP_SETUP': '1'}
command = ['omp', '--no-extensions', '--no-skills', '--no-rules', '--no-context-files', '--no-lsp', '--no-title',
           '--no-session', '--motion', 'none', '-e', str(consumer / 'index.ts'), '-e', str(observer)]
master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 52, 140, 0, 0))
process = subprocess.Popen(command, cwd=work, env=env, stdin=slave, stdout=slave, stderr=slave, start_new_session=True)
os.close(slave)
raw = bytearray()
actions = []
frames = []
started = time.monotonic()

def drain(seconds):
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        ready, _, _ = select.select([master], [], [], min(0.1, max(0, until - time.monotonic())))
        if ready:
            try:
                data = os.read(master, 65536)
            except OSError:
                return
            if not data:
                return
            raw.extend(data)
            if b'\x1b[6n' in data:
                os.write(master, b'\x1b[1;1R')
        elif process.poll() is not None:
            return

def until(text, start=0):
    deadline = time.monotonic() + 25
    while text.encode() not in raw[start:]:
        if process.poll() is not None or time.monotonic() > deadline:
            raise RuntimeError('Terminal did not display: ' + text)
        drain(0.1)
    drain(0.3)

def send(data, label):
    actions.append({'seconds': round(time.monotonic() - started, 3), 'action': label, 'bytes': data.decode('utf8')})
    os.write(master, data)
    drain(0.3)

def frame(name):
    filename = name + '.ansi'
    (out / filename).write_bytes(raw)
    frames.append({'raw': filename, 'png': name + '.png'})

status = None
error = None
try:
    until('Utility fixture ready')
    send(b'/fixture-tools\r', 'Open copied consumer command under a nonconflicting fixture name')
    until('Tools setup')
    frame('01-scope-menu')
    send(b'\r', 'Choose Session only')
    until('Tools for this session')
    send(b'\r', 'Edit selection')
    until('Tools Configuration')
    send(b'\x18', 'Disable all tools in the draft')
    send(b'read', 'Search for read')
    send(b'\r', 'Enable the selected read tool')
    drain(0.4)
    frame('02-unsaved-selection')
    send(b'\x13', 'Save explicit selection')
    until('saved.')
    start = len(raw)
    send(b'/utils-evidence\r', 'Assert actual active tools and stored branch entry')
    until('UTILITY_SELECTION_OK', start)
    frame('03-saved-consumer')
    result = json.loads((out / 'consumer-result.json').read_text())
    if not result['ok']:
        raise RuntimeError(str(result))
    send(b'/utils-exit\r', 'Shut down disposable OMP')
    process.wait(timeout=10)
    drain(0.1)
    status = process.returncode
    if status:
        raise RuntimeError('OMP exited with ' + str(status))
except Exception as exc:
    error = str(exc)
    raise
finally:
    if process.poll() is None:
        os.killpg(process.pid, signal.SIGTERM)
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            process.wait(timeout=5)
    os.close(master)
    (out / 'terminal.ansi').write_bytes(raw)
    (out / 'provenance.json').write_text(json.dumps({
        'package': 'pi-utils', 'version': json.loads((utils / 'package.json').read_text())['version'],
        'revision': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip(),
        'ompVersion': subprocess.check_output(['omp', '--version'], env=env, cwd=work, text=True).strip(),
        'command': command, 'cwd': str(work), 'isolatedHome': str(home), 'exitCode': status,
        'processExitCode': process.returncode, 'error': error, 'columns': 140, 'rows': 52,
        'actions': actions, 'frames': frames, 'capture': 'Actual PTY bytes at recorded interaction points; no model calls',
        'utilityFilesSha256': {str(p.relative_to(utils)): hashlib.sha256(p.read_bytes()).hexdigest() for p in utils.rglob('*') if p.is_file()},
        'consumerSource': str(root / 'pi-extension-tools'),
        'temporaryConsumerEdit': 'Scoped-command import changed to /omp; command renamed fixture-tools to avoid OMP built-in /tools',
    }, indent=2) + '\n')
print(json.dumps({'ok': True, 'out': str(out), 'frames': frames}))
