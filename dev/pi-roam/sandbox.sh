#!/usr/bin/env bash
# Runs a command of a plugin's folder (its working directory) with no way to the desktop it is started from: no display
# or session bus, a network of its own (loopback alone, so no abstract X11 socket either), an empty home and /tmp, and
# processes of its own that all end with it. For tests that type commands into real shells: whatever such a shell
# starts, it opens no window, changes no file of yours, and outlives nothing. The checkout is read-only.
#
#   ../dev/pi-roam/sandbox.sh node --test tests/x.test.ts
#   SANDBOX_WRITES=docs/screenshots ../dev/pi-roam/sandbox.sh npm run screenshots
#
# SANDBOX_READS names more folders to show in it, separated by colons. Needs Linux with bubblewrap.
set -euo pipefail
command -v bwrap >/dev/null || { echo "sandbox: install bubblewrap (bwrap) first" >&2; exit 1; }
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)
here=$(pwd -P)
node=$(dirname "$(dirname "$(readlink -f "$(command -v node)")")")
args=(--unshare-all --die-with-parent --new-session --clearenv
	--ro-bind /usr /usr --proc /proc --dev /dev --tmpfs /tmp --tmpfs /home --dir /home/user --tmpfs /run --dir /run/box)
for link in bin sbin lib lib64; do
	if [ -L "/$link" ]; then args+=(--symlink "$(readlink "/$link")" "/$link"); elif [ -d "/$link" ]; then args+=(--ro-bind "/$link" "/$link"); fi
done
for file in passwd group fonts ssl ca-certificates nsswitch.conf ld.so.cache; do args+=(--ro-bind-try "/etc/$file" "/etc/$file"); done
args+=(--ro-bind "$node" /opt/node --ro-bind "$root" "$root")
IFS=: read -ra reads <<<"${SANDBOX_READS:-}"
for folder in "${reads[@]}"; do args+=(--ro-bind "$folder" "$folder"); done
if [ -n "${SANDBOX_WRITES:-}" ]; then args+=(--bind "$here/$SANDBOX_WRITES" "$here/$SANDBOX_WRITES"); fi
for name in PI_ROAM_BROWSER_TESTS CHROMIUM_BIN; do args+=(--setenv "$name" "${!name:-}"); done
exec bwrap "${args[@]}" --setenv HOME /home/user --setenv XDG_RUNTIME_DIR /run/box --setenv USER "$(id -un)" --setenv LANG C.UTF-8 \
	--setenv SHELL "${SANDBOX_SHELL:-/bin/sh}" --setenv PATH /opt/node/bin:/usr/bin:/bin --setenv PI_ROAM_SANDBOX 1 --chdir "$here" "$@"
