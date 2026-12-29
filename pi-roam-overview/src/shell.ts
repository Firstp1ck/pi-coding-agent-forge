// Commands on a session's machine, as the card runs them: no shell unless a script says so, nothing waits on a person,
// output kept to a bound.

import { type Context, invalid, withCancel } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { messages } from "./messages.ts";

export type Output = { readonly code: number; readonly stdout: string; readonly stderr: string };

export type RunOptions = {
	readonly timeout?: number;
	readonly limit?: number;
	readonly env?: Record<string, string>;
};

const QUIET: Record<string, string> = {
	GIT_TERMINAL_PROMPT: "0",
	GIT_PAGER: "cat",
	GH_PROMPT_DISABLED: "1",
	GH_NO_UPDATE_NOTIFIER: "1",
	GH_PAGER: "cat",
	PAGER: "cat",
	NO_COLOR: "1",
};

/** A machine's commands in one folder. */
export type Shell = {
	readonly folder: string;
	/** Runs `argv`; a program that can't start answers code 127, one out of time 124. */
	run(argv: readonly string[], options?: RunOptions): Promise<Output>;
	/** Runs a POSIX `sh` script with `args` as `$1`…. */
	sh(script: string, args?: readonly string[], options?: RunOptions): Promise<Output>;
	/** As `run`, refused in the command's words unless it exits 0. */
	must(argv: readonly string[], options?: RunOptions): Promise<Output>;
};

export function shellIn(env: ExecutionEnv, folder: string, context: Context): Shell {
	const run = async (argv: readonly string[], options: RunOptions = {}): Promise<Output> => {
		const limit = options.limit ?? 512 * 1024;
		const cancel = withCancel(context);
		let stdout = "";
		let stderr = "";
		const result = await env.exec(
			argv,
			{
				cwd: folder,
				timeout: options.timeout ?? 15_000,
				env: { ...QUIET, ...options.env },
				onOutput: (text, _context, info) => {
					if (info.stream === "stderr") stderr = (stderr + text).slice(-8192);
					else if (stdout.length < limit) stdout = (stdout + text).slice(0, limit);
				},
			},
			cancel.context,
		);
		context.abortSignal?.throwIfAborted();
		if (result.ok) return { code: result.value.exitCode, stdout, stderr };
		return { code: result.error.code === "timeout" ? 124 : 127, stdout, stderr: result.error.message };
	};
	return {
		folder,
		run,
		sh: (script, args = [], options) => run(["/bin/sh", "-c", script, "sh", ...args], options),
		must: async (argv, options) => {
			const out = await run(argv, options);
			if (out.code !== 0) throw refused(`${argv[0]} ${argv[1] ?? ""}`, out);
			return out;
		},
	};
}

/** The refusal of a command that failed, in the last lines it said. */
export function refused(command: string, out: Output) {
	const said = (out.stderr.trim() || out.stdout.trim()).split("\n").slice(-4).join(" · ");
	const words = said === "" ? (out.code === 124 ? "timed out" : `exit ${out.code}`) : said;
	return invalid("args", `overview: ${command}: ${words}`, { message: messages.message("failed", words) });
}
