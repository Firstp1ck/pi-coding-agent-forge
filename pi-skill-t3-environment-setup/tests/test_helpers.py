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


class ServeRouteTests(unittest.TestCase):
    CONFIG = {
        'TCP': {'443': {'HTTPS': True}, '8443': {'HTTPS': True}, '2222': {'TCPForward': '127.0.0.1:22'}},
        'Web': {
            'host.example.ts.net:443': {'Handlers': {'/': {'Proxy': 'http://127.0.0.1:8080'}}},
            'host.example.ts.net:8443': {'Handlers': {'/': {'Proxy': 'http://127.0.0.1:3773'}}},
        },
    }

    def run_script(self, text, port):
        return subprocess.run(
            [sys.executable, str(SCRIPTS / 'serve_route.py'), '--https-port', str(port)],
            input=text, capture_output=True, text=True, timeout=30)

    def status(self, port, config=None):
        run = self.run_script(json.dumps(self.CONFIG if config is None else config), port)
        return run.returncode, json.loads(run.stdout)

    def test_existing_t3_route_is_kept(self):
        code, result = self.status(8443)
        self.assertEqual((code, result['status']), (0, 'configured'))

    def test_other_service_blocks_the_port_and_a_free_one_is_offered(self):
        code, result = self.status(443)
        self.assertEqual((code, result['status']), (1, 'occupied'))
        self.assertEqual(result['routes_on_port'][0]['target'], 'http://127.0.0.1:8080')
        self.assertEqual(result['backend_already_on_ports'], [8443])
        self.assertNotIn(8443, result['free_ports'])

    def test_tcp_forward_foreground_route_and_funnel_are_occupied(self):
        self.assertEqual(self.status(2222)[0], 1)
        foreground = {'Foreground': {'session': {'Web': {'h:9443': {'Handlers': {'/': {'Path': '/srv'}}}}}}}
        self.assertEqual(self.status(9443, foreground)[0], 1)
        funnel = dict(self.CONFIG, AllowFunnel={'host.example.ts.net:8443': True})
        self.assertEqual(self.status(8443, funnel)[0], 1)

    def test_a_subpath_or_remote_proxy_is_not_the_t3_route(self):
        for handlers in ({'/app': {'Proxy': 'http://127.0.0.1:3773'}}, {'/': {'Proxy': 'http://10.0.0.2:3773'}}):
            self.assertEqual(self.status(8443, {'Web': {'h:8443': {'Handlers': handlers}}})[0], 1)

    def test_no_routes_is_free_but_missing_output_is_not_checked(self):
        self.assertEqual(self.status(443, {})[1]['status'], 'free')
        for text in ('', 'Tailscale is stopped.', '[]', '{"Web": {"host": {}}}'):
            run = self.run_script(text, 443)
            self.assertEqual((run.returncode, run.stdout), (2, ''))


if __name__ == '__main__':
    unittest.main()
