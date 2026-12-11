#!/usr/bin/env bash
set -euo pipefail

script="${BASH_SOURCE[0]}"
if [[ -L "$script" ]]; then
  script="$(realpath "$script" 2>/dev/null || readlink -f "$script" 2>/dev/null || printf '%s' "$script")"
fi
if [[ "$script" == */* ]]; then
  script_dir="${script%/*}"
else
  script_dir="."
fi

if [[ -z "${NODE_COMPILE_CACHE:-}" && -z "${NODE_DISABLE_COMPILE_CACHE:-}" ]]; then
  cache_base="${XDG_CACHE_HOME:-${HOME:-}/.cache}"
  if [[ -n "$cache_base" && "$cache_base" != "/.cache" ]]; then
    export NODE_COMPILE_CACHE="$cache_base/pi-sync-symlinks-node-cache"
  fi
fi

exec node "$script_dir/sync-pi-package-symlinks.mjs" "$@"
