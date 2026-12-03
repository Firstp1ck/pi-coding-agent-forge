from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import importlib.util
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch


PACKAGE = Path(__file__).resolve().parents[1]
SCRIPTS = PACKAGE / 'skills/t3-environment-setup/scripts'


def load(name):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


env = load('environments')
backup = load('backup')


def record(**fields):
    return env.validate_record(dict(SSH_HOST='host.example.ts.net', SSH_USER='agent',
                                    OS='linux', ENDPOINT='https://host.example.ts.net:8443/', **fields))


class RegistryTests(unittest.TestCase):
    def test_roundtrip_windows_path_and_overlapping_names(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / '.env'
            records = {'host': record(STATE_DIR=r'C:\Users\agent user\.t3\userdata'),
                       'host_two': record()}
            env.write_registry(path, records)
            self.assertEqual(env.read_registry(path), records)
            result = subprocess.run([sys.executable, str(SCRIPTS / 'environments.py'),
                                     '--env-file', str(path), 'list'], capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual([r['name'] for r in json.loads(result.stdout)], ['host', 'host_two'])

    def test_refuses_secret_keys_duplicates_and_credential_urls(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / '.env'
            env.write_registry(path, {'host': record()})
            original = path.read_text()
            for line in ['T3_HOST_PASSWORD=hidden', 'T3_HOST_SSH_HOST=other']:
                path.write_text(original + line + '\n')
                with self.assertRaises(ValueError):
                    env.read_registry(path)
        for url in ['http://host.example.ts.net/', 'https://user:secret@host.example.ts.net/',
                    'https://host.example.ts.net/pair#token=secret', 'https://host.example.ts.net/?key=secret']:
            with self.assertRaises(ValueError):
                env.endpoint(url)

    def test_save_requires_explicit_replacement(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / '.env'
            cmd = [sys.executable, str(SCRIPTS / 'environments.py'), '--env-file', str(path),
                   'save', 'host', '--host', 'host.example.ts.net', '--user', 'agent',
                   '--os', 'linux', '--endpoint', 'https://host.example.ts.net/']
            self.assertEqual(subprocess.run(cmd, capture_output=True).returncode, 0)
            first = path.read_bytes()
            self.assertEqual(subprocess.run(cmd, capture_output=True).returncode, 2)
            self.assertEqual(path.read_bytes(), first)
            self.assertEqual(subprocess.run(cmd + ['--replace'], capture_output=True).returncode, 0)

    def test_versions_differ_but_protocols_match_then_mismatch(self):
        def fetch(url, descriptor=False):
            if not descriptor:
                return {'status': 200}
            return {'protocol': 2, 'serverVersion': 'old' if '127.0.0.1' in url else 'new'}
        with patch.object(env, 'fetch', side_effect=fetch):
            self.assertTrue(env.probe(record(), 'http://127.0.0.1:3773')['protocol_compatible'])
        with patch.object(env, 'fetch', side_effect=lambda url, descriptor=False:
                          {'protocol': 1 if '127.0.0.1' in url else 2} if descriptor else {'status': 200}):
            self.assertFalse(env.probe(record(), 'http://127.0.0.1:3773')['protocol_compatible'])

    def test_fetch_refuses_redirect_at_http_boundary(self):
        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(302)
                self.send_header('Location', '/redirected')
                self.end_headers()

            def log_message(self, *args):
                pass

        server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with self.assertRaises(env.urllib.error.HTTPError):
                env.fetch('http://127.0.0.1:' + str(server.server_port) + '/')
        finally:
            server.shutdown()
            server.server_close()
            thread.join()


class BackupTests(unittest.TestCase):
    def test_wal_snapshot_while_ownership_database_is_locked(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            state = root / 'userdata'
            state.mkdir()
            with closing(sqlite3.connect(state / 'statev2.sqlite')) as source, \
                    closing(sqlite3.connect(state / 'server-owner.sqlite')) as owner:
                source.execute('PRAGMA journal_mode=WAL')
                source.execute('PRAGMA wal_autocheckpoint=0')
                source.execute('CREATE TABLE domain_data (value TEXT NOT NULL)')
                source.execute("INSERT INTO domain_data VALUES ('expected independent value')")
                source.commit()
                owner.execute('CREATE TABLE ownership (owner TEXT)')
                owner.commit()
                owner.execute('BEGIN EXCLUSIVE')
                (state / 'settings.json').write_text('{"theme":"dark"}')
                result = backup.create(state, root / 'backups', [], 5)
                target = Path(result['backup'])
                self.assertEqual(result['quick_check'], 'ok')
                self.assertFalse((target / 'server-owner.sqlite').exists())
                with closing(sqlite3.connect(target / 'statev2.sqlite')) as db:
                    self.assertEqual(db.execute('SELECT value FROM domain_data').fetchall(),
                                     [('expected independent value',)])
                    self.assertEqual(db.execute('PRAGMA quick_check').fetchall(), [('ok',)])
                self.assertEqual(json.loads((target / 'settings.json').read_text()), {'theme': 'dark'})

    def test_unknown_schema_and_unfinished_status_block_restart(self):
        with tempfile.TemporaryDirectory() as tmp:
            state = Path(tmp)
            with closing(sqlite3.connect(state / 'statev2.sqlite')) as db:
                self.assertFalse(backup.inspect(state)['idle'])
                db.execute('CREATE TABLE orchestration_v2_projection_runs (status TEXT NOT NULL)')
                db.execute("INSERT INTO orchestration_v2_projection_runs VALUES ('completed')")
                db.commit()
                self.assertTrue(backup.inspect(state)['idle'])
                for status in ['running', 'waiting', 'future-status']:
                    db.execute('INSERT INTO orchestration_v2_projection_runs VALUES (?)', (status,))
                    db.commit()
                    self.assertFalse(backup.inspect(state)['idle'])

    def test_deadline_and_raw_database_copy_guard(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            state = root / 'userdata'
            state.mkdir()
            with closing(sqlite3.connect(state / 'statev2.sqlite')) as db:
                db.execute('CREATE TABLE data (value TEXT)')
                db.commit()
            with self.assertRaises(TimeoutError):
                backup.sqlite_backup(state / 'statev2.sqlite', root / 'expired.sqlite', time.monotonic() - 1)
            with self.assertRaises(ValueError):
                backup.create(state, root / 'backups', [state / 'statev2.sqlite'], 5)
            with self.assertRaises(ValueError):
                backup.create(state, root / 'backups', [root / 'other.sqlite3'], 5)
            with self.assertRaises(ValueError):
                backup.create(state, state / 'backups', [], 5)


if __name__ == '__main__':
    unittest.main()
