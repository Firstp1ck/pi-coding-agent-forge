// Programs on a machine: one run to its end, and the history reader (`scan.ts`), copied there and run by its Node, so
// the server never reads gigabytes itself and every machine is read the same way.

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pluginFile } from "@earendil-works/chord/plugins";
import { appendedPath, type Context, type FolderPath } from "@earendil-works/pi-roam/v1";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import type { ScanAnswer, ScanOptions } from "./scan.ts";

/** `code` is `undefined` where the program could not be started. */
export type Output = { readonly code: number | undefined; readonly stdout: string; readonly stderr: string };

export async function run(
	host: MachineHost,
	argv: readonly string[],
	options: { readonly timeout: number; readonly onError?: (text: string) => void },
	context: Context,
): Promise<Output> {
	const stdout: string[] = [];
	let stderr = "";
	const result = await host.env.exec(
		argv,
		{
			cwd: host.home,
			timeout: options.timeout,
			env: { NO_COLOR: "1" },
			onOutput: (text, _context, { stream }) => {
				if (stream === "stdout") stdout.push(text);
				else {
					stderr = (stderr + text).slice(-8192);
					options.onError?.(text);
				}
			},
		},
		context,
	);
	context.abortSignal?.throwIfAborted();
	// 127: the machine started something that found no such program.
	const code = result.ok && result.value.exitCode !== 127 ? result.value.exitCode : undefined;
	return { code, stdout: stdout.join(""), stderr };
}

/** The machine has no Node that runs the reader (22.18 or newer). */
export class NoNode extends Error {}

/** The longest a first read of a long history may take. */
const SCAN_MS = 15 * 60_000;

export async function readHistory(
	host: MachineHost,
	node: string,
	progress: (done: number, total: number) => void,
	context: Context,
): Promise<ScanAnswer> {
	const program = await readFile(pluginFile("src/scan.ts"), "utf8");
	const folder = appendedPath(host.uploads as FolderPath, "../usage");
	const name = `scan-${createHash("sha256").update(program).digest("hex").slice(0, 16)}.mts`;
	const path = folder === undefined ? undefined : appendedPath(folder as FolderPath, name);
	if (folder === undefined || path === undefined) throw new Error("no folder for the reader");
	const there = await host.env.readTextFile(path, context);
	if (!there.ok || there.value !== program) {
		await host.env.createDir(folder, { recursive: true }, context);
		const written = await host.env.writeFile(path, program, context);
		if (!written.ok) throw new Error("the reader can't be written");
	}
	const options: ScanOptions = { folder, home: host.home, piRoam: host.hidden };
	let line = "";
	const onError = (text: string) => {
		const lines = (line + text).split("\n");
		line = lines.pop() ?? "";
		for (const each of lines) {
			if (!each.startsWith('{"done":')) continue;
			const { done, total } = JSON.parse(each) as { done: number; total: number };
			progress(done, total);
		}
	};
	const argv = [node, path, "--scan", JSON.stringify(options)];
	const out = await run(host, argv, { timeout: SCAN_MS, onError }, context);
	if (out.code === undefined || /ERR_UNKNOWN_FILE_EXTENSION/.test(out.stderr)) throw new NoNode();
	if (out.code !== 0) throw new Error(`the reader failed: ${out.stderr.slice(-2000)}`);
	return JSON.parse(out.stdout) as ScanAnswer;
}
