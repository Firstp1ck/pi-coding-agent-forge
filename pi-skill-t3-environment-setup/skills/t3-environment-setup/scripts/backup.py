"""Inspect T3 runs or make a verified, bounded backup on the target host."""

import argparse
from contextlib import closing
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import shutil
import sqlite3
import time
import uuid


TERMINAL = {'completed', 'failed', 'cancelled', 'interrupted', 'rolled_back'}


def connect_readonly(path):
    return sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True, timeout=2)


def inspect(state):
    with closing(connect_readonly(state / 'statev2.sqlite')) as db:
        table = db.execute("SELECT name FROM sqlite_master WHERE name = ?",
                           ('orchestration_v2_projection_runs',)).fetchone()
        if not table:
            return {'idle': False, 'reason': 'Unknown run schema; inspect through this T3 version',
                    'active_runs': None}
        rows = db.execute('SELECT status, count(*) FROM orchestration_v2_projection_runs GROUP BY status').fetchall()
        active = {status: count for status, count in rows if status not in TERMINAL}
        return {'idle': not active, 'active_runs': active,
                'scope': 'T3 database only; check terminals and provider processes separately'}


def sqlite_backup(source, destination, deadline):
    def progress(status, remaining, total):
        if time.monotonic() >= deadline:
            raise TimeoutError('SQLite backup deadline exceeded')

    src = connect_readonly(source)
    dst = sqlite3.connect(destination)
    try:
        src.backup(dst, pages=256, progress=progress, sleep=0.05)
        dst.set_progress_handler(lambda: int(time.monotonic() >= deadline), 1000)
        result = dst.execute('PRAGMA quick_check').fetchall()
        if result != [('ok',)]:
            raise ValueError('SQLite backup quick_check failed')
        os.chmod(destination, 0o600)
    finally:
        src.close()
        dst.close()


def create(state, root, preserve, timeout):
    state = state.resolve()
    root = root.resolve()
    if root == state or state in root.parents:
        raise ValueError('Backup root must be outside the live userdata directory')
    for path in preserve:
        path = path.resolve()
        if path == state or path in state.parents or (path.is_dir() and state in path.parents):
            raise ValueError('Preserve individual settings files, not the live state directory')
        if path.suffix in {'.sqlite', '.sqlite3', '.db'} or path.name.endswith(('-wal', '-shm', '-journal')):
            raise ValueError('SQLite files require the backup API, not --preserve')
    root.mkdir(parents=True, exist_ok=True)
    name = datetime.now(timezone.utc).strftime('setup-%Y%m%dT%H%M%SZ-') + uuid.uuid4().hex[:8]
    target = root / name
    target.mkdir(mode=0o700)
    deadline = time.monotonic() + timeout
    try:
        sqlite_backup(state / 'statev2.sqlite', target / 'statev2.sqlite', deadline)
        copied = []
        for filename in ['settings.json', 'keybindings.json', 'environment-id', 'server-runtime.json']:
            source = state / filename
            if source.exists():
                shutil.copy2(source, target / filename)
                copied.append(str(source))
        for number, source in enumerate(preserve):
            if time.monotonic() >= deadline:
                raise TimeoutError('Backup deadline exceeded')
            dest = target / ('preserved-' + str(number))
            if source.is_dir():
                shutil.copytree(source, dest, symlinks=True)
            else:
                shutil.copy2(source, dest, follow_symlinks=False)
            copied.append({'source': str(source), 'backup': dest.name})
        manifest = {'state_dir': str(state), 'quick_check': 'ok', 'preserved': copied}
        (target / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
        return {'backup': str(target), 'quick_check': 'ok'}
    except Exception:
        # A partial directory must never look like a verified backup.
        (target / 'INCOMPLETE').write_text('Backup failed; do not restore without inspection.\n', encoding='utf-8')
        raise


def main():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest='command', required=True)
    for command in ['inspect', 'create']:
        q = sub.add_parser(command)
        q.add_argument('--state-dir', type=lambda v: Path(v).expanduser(), required=True)
        if command == 'create':
            q.add_argument('--backup-root', type=lambda v: Path(v).expanduser(), required=True)
            q.add_argument('--preserve', type=lambda v: Path(v).expanduser(), action='append', default=[])
            q.add_argument('--timeout', type=int, default=120)
    a = p.parse_args()
    try:
        if a.command == 'inspect':
            result = inspect(a.state_dir)
        else:
            if not 1 <= a.timeout <= 3600:
                raise ValueError('Timeout must be between 1 and 3600 seconds')
            result = create(a.state_dir, a.backup_root, a.preserve, a.timeout)
        print(json.dumps(result, indent=2))
        return 3 if result.get('idle') is False else 0
    except (OSError, sqlite3.Error, ValueError, TimeoutError) as e:
        p.exit(2, 'T3 state operation failed: ' + str(e) + '\n')


if __name__ == '__main__':
    raise SystemExit(main())
