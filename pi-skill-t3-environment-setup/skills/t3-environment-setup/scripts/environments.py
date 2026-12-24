"""Read a private T3 host registry as data; never execute dotenv values."""

import argparse
import ipaddress
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request


def default_registry_file():
    override = os.environ.get('T3_ENVIRONMENTS_FILE')
    if override:
        return Path(override).expanduser()
    if os.name == 'nt':
        base = Path(os.environ.get('APPDATA') or Path.home())
        return base / 't3-environment-setup' / 'environments.env'
    base = Path(os.environ.get('XDG_CONFIG_HOME') or (Path.home() / '.config'))
    return base / 't3-environment-setup' / 'environments.env'


def legacy_package_file():
    here = Path(__file__).resolve()
    if len(here.parents) <= 3:
        return None
    pkg_root = here.parents[3]
    if here.parents[2].name != 'skills' or not (pkg_root / 'package.json').is_file():
        return None
    return pkg_root / '.env'


DEFAULT_FILE = default_registry_file()
LEGACY_FILE = legacy_package_file()
FIELDS = {'SSH_HOST', 'SSH_USER', 'SSH_PORT', 'OS', 'ENDPOINT', 'T3_PORT',
          'STATE_DIR', 'PROVIDERS', 'PRESERVE_URLS'}
ID = re.compile(r'[a-z][a-z0-9_]{0,31}\Z')


def endpoint(value, *, allow_loopback=False):
    u = urllib.parse.urlsplit(value)
    loopback = u.hostname in {'localhost', '127.0.0.1', '::1'}
    if (u.scheme != 'https' and not (allow_loopback and loopback and u.scheme == 'http')):
        raise ValueError('Endpoints require HTTPS; client HTTP is allowed only on loopback')
    if (not u.hostname or u.username is not None or u.password is not None
            or u.query or u.fragment or u.path not in {'', '/'}
            or any(c.isspace() for c in value) or '\\' in value):
        raise ValueError('Use a root endpoint without credentials, query or fragment')
    if u.port is not None and not 1 <= u.port <= 65535:
        raise ValueError('Invalid endpoint port')
    return value.rstrip('/') + '/'


def validate_record(record):
    required = {'SSH_HOST', 'SSH_USER', 'OS', 'ENDPOINT'}
    if required - record.keys():
        raise ValueError('Missing host fields: ' + ', '.join(sorted(required - record.keys())))
    if record.keys() - FIELDS:
        raise ValueError('Unknown registry fields; credentials do not belong in this file')
    host = record['SSH_HOST']
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._:-]*', host):
        raise ValueError('Invalid SSH host')
    if ':' in host:
        ipaddress.IPv6Address(host)
    if not re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.@\\-]*', record['SSH_USER']):
        raise ValueError('Invalid SSH user')
    if record['OS'] not in {'linux', 'sailfish', 'macos', 'windows'}:
        raise ValueError('OS must be linux, sailfish, macos or windows')
    for field, default in [('SSH_PORT', '22'), ('T3_PORT', '3773')]:
        record.setdefault(field, default)
        if not record[field].isdigit() or not 1 <= int(record[field]) <= 65535:
            raise ValueError('Invalid port in ' + field)
    record['ENDPOINT'] = endpoint(record['ENDPOINT'])
    record.setdefault('STATE_DIR', '~/.t3/userdata')
    record.setdefault('PROVIDERS', '')
    record.setdefault('PRESERVE_URLS', '')
    for provider in (p for p in record['PROVIDERS'].split(',') if p):
        if not re.fullmatch(r'[a-z][a-z0-9-]*', provider):
            raise ValueError('Invalid provider name')
    if record['PRESERVE_URLS']:
        record['PRESERVE_URLS'] = ','.join(endpoint(v) for v in record['PRESERVE_URLS'].split(','))
    for value in record.values():
        if not isinstance(value, str) or any(ord(c) < 32 for c in value):
            raise ValueError('Registry values must be single-line text')
    return record


def read_registry(path):
    values = {}
    for number, line in enumerate(path.read_text(encoding='utf-8-sig').splitlines(), 1):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        key, sep, value = line.partition('=')
        key, value = key.strip(), value.strip()
        if not sep or not re.fullmatch(r'T3_[A-Z0-9_]+', key) or key in values:
            raise ValueError(f'Invalid or duplicate key on line {number}')
        if value.startswith('"'):
            value = json.loads(value)
            if not isinstance(value, str):
                raise ValueError(f'Expected text on line {number}')
        elif value.startswith("'"):
            if len(value) < 2 or not value.endswith("'") or "'" in value[1:-1]:
                raise ValueError(f'Invalid quote on line {number}')
            value = value[1:-1]
        elif any(c.isspace() for c in value):
            raise ValueError(f'Quote values containing spaces on line {number}')
        values[key] = value
    ids = values.pop('T3_ENVIRONMENTS', '').split(',')
    if ids == ['']:
        ids = []
    if len(set(ids)) != len(ids) or any(not ID.fullmatch(i) for i in ids):
        raise ValueError('T3_ENVIRONMENTS must list unique lowercase identifiers')
    registry = {}
    for name in ids:
        prefix = 'T3_' + name.upper() + '_'
        record = {field: values.pop(prefix + field) for field in sorted(FIELDS) if prefix + field in values}
        registry[name] = validate_record(record)
    if values:
        raise ValueError('Unrecognized registry keys; remove undeclared hosts or credential fields')
    return registry


def write_registry(path, records):
    lines = ['# Private T3 host metadata only. Never add passwords or pairing credentials.',
             'T3_ENVIRONMENTS=' + ','.join(records)]
    for name, record in records.items():
        lines.append('')
        lines.extend('T3_' + name.upper() + '_' + key + '=' + json.dumps(value, ensure_ascii=False)
                     for key, value in validate_record(dict(record)).items())
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=path.parent,
                                         prefix='.registry-', delete=False) as f:
            temporary = Path(f.name)
            f.write('\n'.join(lines) + '\n')
        if os.name != 'nt':
            os.chmod(temporary, 0o600)
        os.replace(temporary, path)
    finally:
        if temporary is not None and temporary.exists():
            temporary.unlink()


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def fetch(url, *, descriptor=False):
    opener = urllib.request.build_opener(NoRedirect)
    try:
        response = opener.open(url, timeout=10)
    except urllib.error.HTTPError as error:
        error.close()
        raise
    with response as r:
        if r.status != 200:
            raise ValueError('Expected HTTP 200')
        if not descriptor:
            return {'status': r.status, 'certificate_verified': url.startswith('https://')}
        data = r.read(1024 * 1024 + 1)
        if len(data) > 1024 * 1024:
            raise ValueError('T3 descriptor exceeds 1 MiB')
        d = json.loads(data)
        if not isinstance(d, dict) or not all(isinstance(d.get(k), str) and d[k]
                                             for k in ['environmentId', 'serverVersion']):
            raise ValueError('Endpoint does not provide a T3 environment descriptor')
        protocol = d.get('orchestrationProtocolVersion', 1)
        if type(protocol) is not int or protocol < 1:
            raise ValueError('Invalid T3 orchestration protocol')
        return {k: d[k] for k in ['environmentId', 'serverVersion']} | {'protocol': protocol}


def probe(record, client_url=None):
    url = record['ENDPOINT']
    result = {'endpoint': url, 'http': fetch(url),
              't3': fetch(url + '.well-known/t3/environment', descriptor=True),
              'preserved': {u: fetch(u) for u in record['PRESERVE_URLS'].split(',') if u},
              'authenticated_connection_tested': False}
    if client_url:
        client = fetch(endpoint(client_url, allow_loopback=True) + '.well-known/t3/environment',
                       descriptor=True)
        result['client'] = client
        result['protocol_compatible'] = client['protocol'] == result['t3']['protocol']
    return result


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--env-file', type=Path, default=DEFAULT_FILE)
    sub = p.add_subparsers(dest='command', required=True)
    sub.add_parser('list')
    for command in ['show', 'probe', 'save']:
        q = sub.add_parser(command)
        q.add_argument('name')
        if command == 'probe':
            q.add_argument('--client-url')
        if command == 'save':
            q.add_argument('--host', required=True)
            q.add_argument('--user', required=True)
            q.add_argument('--os', choices=['linux', 'sailfish', 'macos', 'windows'], required=True)
            q.add_argument('--endpoint', required=True)
            q.add_argument('--ssh-port', default='22')
            q.add_argument('--t3-port', default='3773')
            q.add_argument('--state-dir', default='~/.t3/userdata')
            q.add_argument('--providers', default='')
            q.add_argument('--preserve-urls', default='')
            q.add_argument('--replace', action='store_true')
    a = p.parse_args()
    try:
        if not a.env_file.exists() and a.command != 'save':
            if a.env_file == DEFAULT_FILE and LEGACY_FILE is not None and LEGACY_FILE.exists():
                raise ValueError(
                    f'Registry missing at {a.env_file}; a legacy registry exists at {LEGACY_FILE}. '
                    f'Pass --env-file "{LEGACY_FILE}" or move it to "{a.env_file}".'
                )
            raise ValueError(f'Registry missing at {a.env_file}; create it with save or pass --env-file PATH')
        records = read_registry(a.env_file) if a.env_file.exists() else {}
        if a.command == 'save':
            if not ID.fullmatch(a.name):
                raise ValueError('Use a lowercase identifier with letters, digits or underscores')
            if a.name in records and not a.replace:
                raise ValueError('Host already exists; use --replace for an intentional update')
            records[a.name] = validate_record({
                'SSH_HOST': a.host, 'SSH_USER': a.user, 'SSH_PORT': a.ssh_port,
                'OS': a.os, 'ENDPOINT': a.endpoint, 'T3_PORT': a.t3_port,
                'STATE_DIR': a.state_dir, 'PROVIDERS': a.providers,
                'PRESERVE_URLS': a.preserve_urls})
            write_registry(a.env_file, records)
            output = {'saved': a.name}
        elif a.command == 'list':
            output = [{'name': n, 'os': r['OS'], 'endpoint': r['ENDPOINT']} for n, r in records.items()]
        else:
            if a.name not in records:
                raise ValueError('Unknown saved environment: ' + a.name)
            record = records[a.name]
            if a.command == 'probe':
                output = probe(record, a.client_url)
            else:
                output = dict(record)
                output['ssh_argv'] = ['ssh', '-p', record['SSH_PORT'], '-l', record['SSH_USER'],
                                      '--', record['SSH_HOST']]
        print(json.dumps(output, indent=2))
        return 3 if isinstance(output, dict) and output.get('protocol_compatible') is False else 0
    except (ValueError, OSError, urllib.error.URLError) as e:
        # Exception payloads can contain supplied credentials; do not echo them.
        message = str(e) if type(e) is ValueError else type(e).__name__
        p.exit(2, 'Registry/check failed: ' + message + '\n')


if __name__ == '__main__':
    raise SystemExit(main())
