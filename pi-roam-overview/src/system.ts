// The machine itself: editors to open a folder in, programs listening on ports below it, and its load.

import type { DevServer, Editor, Load } from "./contract.ts";
import { refused, type Shell } from "./shell.ts";

/** An editor by its id, the name shown, and the command names it installs under. */
const EDITORS = [
	["zed", "Zed", "zed zeditor zedit"],
	["code", "VS Code", "code"],
	["code-insiders", "VS Code Insiders", "code-insiders"],
	["codium", "VSCodium", "codium"],
	["cursor", "Cursor", "cursor"],
	["windsurf", "Windsurf", "windsurf"],
	["idea", "IntelliJ IDEA", "idea"],
	["files", "File manager", "xdg-open open"],
] as const;

/** A login shell's usual user folders too: a server started by a service manager has a short `PATH`. */
const PATH = 'PATH="$PATH:$HOME/.local/bin:$HOME/.cargo/bin:/usr/local/bin:/opt/homebrew/bin"';

const FIND = `${PATH}
for name in $1; do command -v "$name" >/dev/null 2>&1 && { command -v "$name"; exit 0; }; done; exit 1`;

export async function readEditors(shell: Shell): Promise<Editor[]> {
	const script = `${PATH}
${EDITORS.map(([id, , names]) => `for name in ${names}; do command -v $name >/dev/null 2>&1 && { echo ${id}; break; }; done`).join("\n")}`;
	const found = new Set((await shell.sh(script)).stdout.split("\n"));
	return EDITORS.filter(([id]) => found.has(id)).map(([id, label]) => ({ id, label }));
}

/** Starts editor `id` on the folder, detached, with the graphical session's environment where the server lacks it. */
const OPEN = `
if [ -z "$WAYLAND_DISPLAY$DISPLAY" ] && command -v systemctl >/dev/null 2>&1; then
	eval "$(systemctl --user show-environment 2>/dev/null | grep -E '^(WAYLAND_DISPLAY|DISPLAY|XDG_RUNTIME_DIR|XAUTHORITY|HYPRLAND_INSTANCE_SIGNATURE)=' | sed 's/^/export /')"
fi
if command -v setsid >/dev/null 2>&1; then setsid "$1" "$2" >/dev/null 2>&1 </dev/null &
else nohup "$1" "$2" >/dev/null 2>&1 </dev/null & fi`;

export async function openEditor(shell: Shell, id: string): Promise<void> {
	const editor = EDITORS.find((each) => each[0] === id);
	const bin = editor === undefined ? "" : (await shell.sh(FIND, [editor[2]])).stdout.trim();
	if (bin === "") throw refused(id, { code: 127, stdout: "", stderr: "not installed on this machine" });
	const out = await shell.sh(OPEN, [bin, shell.folder]);
	if (out.code !== 0) throw refused(id, out);
}

/** `ss -ltnp`'s lines, then each listening process's working folder. */
const LISTENING = `
out=$(ss -H -ltnp 2>/dev/null) || exit 0
printf '%s\\n' "$out"
echo ---
for pid in $(printf '%s\\n' "$out" | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u); do
	cwd=$(readlink "/proc/$pid/cwd" 2>/dev/null) || continue
	printf '%s\\t%s\\t%s\\n' "$pid" "$cwd" "$(tr '\\0' ' ' < /proc/$pid/cmdline 2>/dev/null | cut -c1-200)"
done`;

export function serversOf(output: string, root: string): DevServer[] {
	const [sockets = "", processes = ""] = output.split("\n---\n");
	const inside = new Map<number, { folder: string; command: string }>();
	for (const line of processes.split("\n")) {
		const [pid, folder, command] = line.split("\t");
		if (folder === undefined || (folder !== root && !folder.startsWith(`${root}/`))) continue;
		inside.set(Number(pid), { folder, command: command?.trim() ?? "" });
	}
	const found = new Map<number, DevServer>();
	for (const line of sockets.split("\n")) {
		const port = Number(line.trim().split(/\s+/)[3]?.split(":").at(-1));
		const pid = Number(/pid=(\d+)/.exec(line)?.[1]);
		const process = inside.get(pid);
		if (process !== undefined && port > 0 && !found.has(port)) found.set(port, { port, pid, ...process });
	}
	return [...found.values()].sort((a, b) => a.port - b.port);
}

export async function readServers(shell: Shell, root: string): Promise<DevServer[]> {
	return serversOf((await shell.sh(LISTENING)).stdout, root);
}

const LOAD = `
[ -r /proc/stat ] || exit 1
head -n1 /proc/stat; sleep 0.3; head -n1 /proc/stat
grep -E '^(MemTotal|MemAvailable):' /proc/meminfo
grep -c '^processor' /proc/cpuinfo
df -kP . | tail -n1`;

export function loadOf(output: string): Load {
	const lines = output.trim().split("\n");
	const cpu = (line: string) => {
		const times = line.trim().split(/\s+/).slice(1, 9).map(Number);
		return { total: times.reduce((sum, each) => sum + each, 0), idle: (times[3] ?? 0) + (times[4] ?? 0) };
	};
	const kilobytes = (line: string | undefined) => Number(line?.split(/\s+/)[1]) * 1024;
	const [first, second, total, available, cpus, disk] = lines;
	if (first === undefined || second === undefined || disk === undefined) return { kind: "unavailable" };
	const a = cpu(first);
	const b = cpu(second);
	const spent = b.total - a.total;
	const columns = disk.split(/\s+/);
	return {
		kind: "ready",
		cpu: spent > 0 ? Math.round(100 * (1 - (b.idle - a.idle) / spent)) : 0,
		cpus: Number(cpus) || 1,
		memoryUsed: kilobytes(total) - kilobytes(available),
		memoryTotal: kilobytes(total),
		diskUsed: Number(columns[2]) * 1024,
		diskTotal: (Number(columns[2]) + Number(columns[3])) * 1024,
	};
}

export async function readLoad(shell: Shell): Promise<Load> {
	const out = await shell.sh(LOAD);
	return out.code === 0 ? loadOf(out.stdout) : { kind: "unavailable" };
}
