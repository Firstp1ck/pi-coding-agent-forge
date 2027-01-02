// The machine a sign-in is on, as the readers need it: files below its home, commands and requests. A host such as Pi
// Roam has an environment with contexts of its own; `usageMachine` makes one of it, so nothing here imports a host.

/** `code` is 127 for a program that can't start, 124 for one out of time. */
export type Output = { readonly code: number; readonly stdout: string; readonly stderr: string };

export type UsageMachine = {
	readonly home: string;
	readonly windows: boolean;
	fetch(url: string, init: RequestInit): Promise<Response>;
	/** A file's text, by its path below the home. */
	read(
		file: string,
		signal?: AbortSignal,
	): Promise<{ readonly ok: true; readonly text: string } | { readonly ok: false; readonly missing: boolean }>;
	info(file: string, signal?: AbortSignal): Promise<{ readonly changed: number; readonly size: number } | undefined>;
	/** Runs `argv` in a folder below the home, for at most `seconds`. */
	run(
		argv: readonly string[],
		options: { readonly seconds: number; readonly folder?: string },
		signal?: AbortSignal,
	): Promise<Output>;
};

type Result<T> =
	| { readonly ok: true; readonly value: T }
	| { readonly ok: false; readonly error: { readonly code: string; readonly message?: string } };

/** A host's machine: Pi Roam's `MachineHost`, as far as it is needed. */
type HostMachine<Context, Path extends string> = {
	readonly home: string;
	readonly platform: string;
	fetch(url: string, init: RequestInit): Promise<Response>;
	readonly env: {
		readTextFile(path: Path, context: Context): Promise<Result<string>>;
		fileInfo(path: Path, context: Context): Promise<Result<{ readonly mtimeMs: number; readonly size: number }>>;
		exec(
			argv: readonly string[],
			options: {
				cwd?: string;
				/** In seconds. */
				timeout?: number;
				env?: Record<string, string>;
				onOutput?: (text: string, context: Context, info: { readonly stream: "stdout" | "stderr" }) => void;
			},
			context: Context,
		): Promise<Result<{ readonly exitCode: number }>>;
	};
};

/** What the host makes its contexts and paths with: Pi Roam's `BACKGROUND_CONTEXT`, `withAbortSignal`, `appendedPath`. */
export type HostTools<Context, Path extends string> = {
	readonly background: Context;
	withSignal(signal: AbortSignal, context: Context): Context;
	/** `relative` below `folder` by the machine's rules; `undefined` for a folder that is none. */
	below(folder: string, relative: string): Path | undefined;
};

/** What a command may say on its output. The limits are a few thousand characters. */
const MOST_OUTPUT = 512 * 1024;

export function usageMachine<Context, Path extends string>(
	host: HostMachine<Context, Path>,
	tools: HostTools<Context, Path>,
): UsageMachine {
	const within = (signal: AbortSignal | undefined) =>
		signal === undefined ? tools.background : tools.withSignal(signal, tools.background);
	const below = (relative: string) => tools.below(host.home, relative);
	return {
		home: host.home,
		windows: host.platform === "windows",
		fetch: (url, init) => host.fetch(url, init),
		read: async (file, signal) => {
			const path = below(file);
			const found = path === undefined ? undefined : await host.env.readTextFile(path, within(signal));
			signal?.throwIfAborted();
			if (found?.ok) return { ok: true, text: found.value };
			return { ok: false, missing: found?.error.code === "not_found" };
		},
		info: async (file, signal) => {
			const path = below(file);
			const found = path === undefined ? undefined : await host.env.fileInfo(path, within(signal));
			signal?.throwIfAborted();
			return found?.ok ? { changed: found.value.mtimeMs, size: found.value.size } : undefined;
		},
		run: async (argv, { seconds, folder }, signal) => {
			let stdout = "";
			let stderr = "";
			const result = await host.env.exec(
				argv,
				{
					cwd: (folder === undefined ? undefined : below(folder)) ?? host.home,
					timeout: seconds,
					env: { HOME: host.home, NO_COLOR: "1" },
					onOutput: (text, _context, { stream }) => {
						if (stream === "stderr") stderr = (stderr + text).slice(-8192);
						else if (stdout.length < MOST_OUTPUT) stdout = (stdout + text).slice(0, MOST_OUTPUT);
					},
				},
				within(signal),
			);
			signal?.throwIfAborted();
			if (result.ok) return { code: result.value.exitCode, stdout, stderr };
			return { code: result.error.code === "timeout" ? 124 : 127, stdout, stderr };
		},
	};
}

/** `promise`, or a rejection once `signal` aborts: that ends this wait alone, not the work. */
export function unlessAborted<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
	if (signal === undefined) return promise;
	return new Promise((resolve, reject) => {
		const left = () => {
			const { reason } = signal;
			reject(reason instanceof Error ? reason : new DOMException("The operation was aborted", "AbortError"));
		};
		if (signal.aborted) left();
		else signal.addEventListener("abort", left, { once: true });
		// Also observed where the wait has ended: work that fails later crashes nothing.
		void promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", left));
	});
}
