// Project scripts: the ones a project's files offer, and the runs of them, each a process of its own on the machine
// with its output in a log file, so it outlives the page and a server restart.

import { stripVTControlCharacters } from "node:util";
import type { Run, Script } from "./contract.ts";
import { refused, type Shell } from "./shell.ts";
import type { KeptRun } from "./store.ts";

/** Scripts of `t3.json` and `package.json` in the shell's folder. */
export async function offeredScripts(shell: Shell): Promise<Script[]> {
	const [t3, pkg, lock] = await Promise.all([
		shell.run(["cat", "t3.json"]),
		shell.run(["cat", "package.json"]),
		shell.sh(
			"if [ -f bun.lock ] || [ -f bun.lockb ]; then echo bun; elif [ -f pnpm-lock.yaml ]; then echo pnpm; elif [ -f yarn.lock ]; then echo yarn; else echo npm; fi",
		),
	]);
	return [...scriptsOfT3(t3.stdout), ...scriptsOfPackage(pkg.stdout, lock.stdout.trim() || "npm")];
}

function parsed(text: string): Record<string, unknown> {
	try {
		const value: unknown = JSON.parse(text);
		return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
	} catch {
		return {};
	}
}

export function scriptsOfT3(text: string): Script[] {
	const scripts = parsed(text).scripts;
	if (!Array.isArray(scripts)) return [];
	return scripts.flatMap((each: { name?: unknown; command?: unknown }) =>
		typeof each?.name === "string" && typeof each.command === "string"
			? [{ id: "", name: each.name.slice(0, 100), command: each.command, source: "t3.json" as const }]
			: [],
	);
}

export function scriptsOfPackage(text: string, manager: string): Script[] {
	const scripts = parsed(text).scripts;
	if (typeof scripts !== "object" || scripts === null) return [];
	return Object.keys(scripts)
		.slice(0, 40)
		.map((name) => ({ id: "", name, command: `${manager} run ${name}`, source: "package.json" as const }));
}

/** Where a machine keeps the runs' logs, beside Pi's uploads. */
export const runsFolder = (uploads: string) => `${uploads}/../overview-runs`;

/** Starts `$3` in a session of its own, its output in `$1/$2.log` and its exit code in `$1/$2.exit`; prints its pid. */
const START = `
mkdir -p "$1" && rm -f "$1/$2.exit" || exit 1
wrapped='sh -c "$1" ; echo $? > "$2"'
if command -v setsid >/dev/null 2>&1; then
	setsid sh -c "$wrapped" sh "$3" "$1/$2.exit" > "$1/$2.log" 2>&1 < /dev/null &
else
	nohup sh -c "$wrapped" sh "$3" "$1/$2.exit" > "$1/$2.log" 2>&1 < /dev/null &
fi
echo $!`;

export async function startRun(shell: Shell, folder: string, run: string, command: string): Promise<number> {
	const out = await shell.sh(START, [folder, run, command]);
	const pid = Number(out.stdout.trim());
	if (out.code !== 0 || !(pid > 1)) throw refused(command, out);
	return pid;
}

/** For each `run pid` pair after the folder: `run exit` (`run` alone: still running; `-1`: gone without a code). */
const STATE = `
folder=$1; shift
while [ $# -gt 1 ]; do
	if [ -f "$folder/$1.exit" ]; then echo "$1 $(cat "$folder/$1.exit")"
	elif ps -o args= -p "$2" 2>/dev/null | grep -qF -- "/$1.exit"; then echo "$1"
	else echo "$1 -1"; fi
	shift 2
done`;

export async function runStates(shell: Shell, folder: string, runs: readonly KeptRun[]): Promise<Run[]> {
	if (runs.length === 0) return [];
	const out = await shell.sh(STATE, [folder, ...runs.flatMap((run) => [run.run, String(run.pid)])]);
	const exits = new Map(out.stdout.split("\n").map((line) => [line.split(" ")[0], line.split(" ")[1]]));
	return runs.map(({ pid: _, ...run }) => {
		const exit = exits.get(run.run);
		return { ...run, running: exit === undefined, exit: Number(exit ?? 0) || 0 };
	});
}

/**
 * Ends the run's whole process group (its script's children too), only while its pid still is the run's: after a
 * reboot the number may be another program's.
 */
const STOP = `
ps -o args= -p "$2" 2>/dev/null | grep -qF -- "/$1.exit" || exit 0
kill -TERM -- "-$2" 2>/dev/null || kill -TERM "$2" 2>/dev/null; true`;

export async function stopRun(shell: Shell, run: KeptRun): Promise<void> {
	await shell.sh(STOP, [run.run, String(run.pid)]);
}

export async function readLog(shell: Shell, folder: string, run: string): Promise<string> {
	const out = await shell.run(["tail", "-c", "20000", `${folder}/${run}.log`]);
	return stripVTControlCharacters(out.stdout);
}

export async function forgetRun(shell: Shell, folder: string, run: string): Promise<void> {
	await shell.run(["rm", "-f", `${folder}/${run}.log`, `${folder}/${run}.exit`]);
}
