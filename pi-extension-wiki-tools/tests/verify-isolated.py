"""Run the package tests in a disposable, offline dependency graph."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

PI_BIN = os.environ.get('PI_BIN') or shutil.which('pi') or 'pi'
PI_ROOT = os.environ.get('PI_ROOT') or next((p for p in Path(PI_BIN).resolve().parents if p.name == 'pi-coding-agent'), None)
if PI_ROOT is None:
    raise SystemExit(f'Set PI_ROOT to the installed pi-coding-agent folder; {PI_BIN} does not lead to one')
PI_ROOT = Path(PI_ROOT).resolve()
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--out', type=Path, required=True)
args = parser.parse_args()
out = args.out.resolve(); out.mkdir(parents=True, exist_ok=True)
package = Path(__file__).resolve().parents[1]
scratch = Path(tempfile.mkdtemp(prefix='wiki-tests-'))
home, work = scratch / 'home', scratch / 'work'
home.mkdir(); work.mkdir()
for source, dest in [(package, work/'package'), (package.parent/'pi-utils', work/'pi-utils')]:
    shutil.copytree(source, dest, ignore=shutil.ignore_patterns('node_modules', '__pycache__'))
modules = work/'node_modules'; (modules/'@firstpick').mkdir(parents=True)
(modules/'@firstpick/pi-utils').symlink_to(work/'pi-utils')
(modules/'typebox').symlink_to(PI_ROOT/'node_modules/typebox')
env = {'PATH':'/usr/bin:/bin', 'HOME':str(home), 'TMPDIR':str(scratch), 'XDG_CONFIG_HOME':str(home/'.config'), 'XDG_CACHE_HOME':str(home/'.cache'), 'XDG_DATA_HOME':str(home/'.local/share'), 'PI_CODING_AGENT_DIR':str(home/'agent'), 'npm_config_cache':str(home/'npm-cache'), 'npm_config_update_notifier':'false', 'PYTHONDONTWRITEBYTECODE':'1', 'PI_OFFLINE':'1', 'OMP_SKIP_SETUP':'1'}
command = ['timeout', '--kill-after=5', '90', 'npm', 'test']
result = subprocess.run(command, cwd=work/'package', env=env, capture_output=True, text=True, timeout=100)
(out/'tests.json').write_text(json.dumps({'command':command,'cwd':str(work/'package'),'environment':env,'scratch':str(scratch),'exitCode':result.returncode,'stdout':result.stdout,'stderr':result.stderr}, indent=2)+'\n')
print(result.stdout); print(result.stderr)
raise SystemExit(result.returncode)
