#!/usr/bin/env python3
"""Say whether an HTTPS port in a saved Tailscale Serve configuration is safe to use for T3.

Reads the JSON printed by `tailscale serve status --json` on the target. Changes nothing.
Exit 0: free or already configured. Exit 1: occupied. Exit 2: unusable input.
"""
import argparse
import json
from pathlib import Path
import sys
from urllib.parse import urlsplit

LOOPBACK = {'127.0.0.1', 'localhost', '::1'}
SUGGESTED_PORTS = [8443, 9443, 10443, 11443]


def port_number(value):
    number = int(value)
    if not 1 <= number <= 65535:
        raise argparse.ArgumentTypeError('port must be between 1 and 65535')
    return number


def port_of(host_port):
    return int(str(host_port).rsplit(':', 1)[1])


def section(config, key):
    value = config.get(key) or {}
    if not isinstance(value, dict):
        raise ValueError(key + ' is not an object')
    return value


def read_routes(config):
    if not isinstance(config, dict):
        raise ValueError('Serve status is not a JSON object')
    # A foreground `tailscale serve` holds its routes in a nested configuration.
    configs = [config, *section(config, 'Foreground').values()]
    used, routes, funnel = set(), [], set()
    for item in configs:
        if not isinstance(item, dict):
            raise ValueError('Foreground entry is not an object')
        used.update(int(port) for port in section(item, 'TCP'))
        funnel.update(port_of(name) for name, on in section(item, 'AllowFunnel').items() if on)
        for name, site in section(item, 'Web').items():
            port = port_of(name)
            used.add(port)
            for path, handler in section(site, 'Handlers').items():
                routes.append({'port': port, 'path': path,
                               'target': handler.get('Proxy') or handler.get('Path') or 'other handler'})
    return used, routes, funnel


def is_backend(target, t3_port):
    parts = urlsplit(target)
    return (parts.scheme == 'http' and parts.hostname in LOOPBACK
            and parts.port == t3_port and parts.path in ('', '/'))


def check(config, https_port, t3_port):
    used, routes, funnel = read_routes(config)
    here = [route for route in routes if route['port'] == https_port]
    mine = [route for route in routes if route['path'] == '/' and is_backend(route['target'], t3_port)]
    if https_port in funnel:
        status, reason = 'occupied', 'Funnel publishes this port to the internet'
    elif https_port not in used:
        status, reason = 'free', 'no Serve route uses this port'
    elif any(route['port'] == https_port for route in mine):
        status, reason = 'configured', 'the root path already proxies to this backend'
    else:
        status, reason = 'occupied', 'another route uses this port'
    result = {'status': status, 'https_port': https_port, 'reason': reason, 'routes_on_port': here,
              'backend_already_on_ports': sorted({route['port'] for route in mine})}
    if status == 'occupied':
        result['free_ports'] = [port for port in SUGGESTED_PORTS if port not in used | funnel]
    return result


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--https-port', type=port_number, required=True)
    p.add_argument('--t3-port', type=port_number, default=3773)
    p.add_argument('--serve-json', default='-', help='file with the Serve status; - reads standard input')
    a = p.parse_args()
    try:
        text = sys.stdin.read() if a.serve_json == '-' else Path(a.serve_json).read_text(encoding='utf-8')
        # Empty output means the command failed on the target, not that no route exists.
        result = check(json.loads(text), a.https_port, a.t3_port)
    except (ValueError, OSError, IndexError, AttributeError, TypeError) as e:
        p.exit(2, 'Not checked: unusable Serve status (' + type(e).__name__ + ')\n')
    print(json.dumps(result, indent=2))
    return 1 if result['status'] == 'occupied' else 0


if __name__ == '__main__':
    raise SystemExit(main())
