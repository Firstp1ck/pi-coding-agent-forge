// `Overview { workspace }` on the server: each call reads what the person may do on the location's machine at that place
// (Use, anew), reaches the machine, places the folder and runs there.

import {
	type Admission,
	type AdmitSelf,
	allow,
	appendedPath,
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	deny,
	type FacetHost,
	type FolderPath,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	sessionOf,
	uuidv7,
	type Watchable,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { LocationInput } from "@earendil-works/pi-roam/v1/harness";
import {
	callerKey,
	callerOfPrincipal,
	givesTo,
	placedFolder,
	ServerRuntime,
	SessionAccess,
	Things,
	WorkspaceKindOf,
} from "@earendil-works/pi-roam/v1/server";
import {
	MachineConnections,
	type MachineHost,
	machineAnswer,
	reachMachine,
} from "@earendil-works/pi-roam/v1/server/environments";
import { placeReachNow } from "@earendil-works/pi-roam/v1/server/files";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Asked,
	type KeptReading,
	type UsageAnswer,
	usageMachine,
	usageReadings,
} from "@firstpick/pi-utils/usage-limits";
import { CommitDraft, type CommitModel } from "./commit-draft.ts";
import { type Git, Overview, type Usage, type UsageProvider } from "./contract.ts";
import * as git from "./git.ts";
import { gh, readPullRequest } from "./github.ts";
import { messages } from "./messages.ts";
import { PlanUsage } from "./plan-usage.ts";
import { ScriptTerminal } from "./script-terminal.ts";
import { forgetRun, offeredScripts, readLog, runStates, runsFolder, startRun, stopRun } from "./scripts.ts";
import { type Shell, shellIn } from "./shell.ts";
import { Store, type KeptReading as StoredReading } from "./store.ts";
import { openEditor, readEditors, readLoad, readServers } from "./system.ts";
import { hidesSomething } from "./terminal.ts";

type Found = { readonly host: MachineHost; readonly shell: Shell; readonly thisDevice: boolean };

const TOOLS = { background: BACKGROUND_CONTEXT, withSignal: withAbortSignal, below: appendedPath };
/** How long a session's worker may take to ask for a plan's usage: longer than its own wait for the provider. */
const PLAN_MS = 20_000;

/** The card says why in words alone. */
function shownUsage(usage: UsageAnswer): Usage {
	const { code: _, ...shown } = usage;
	return shown.kind === "ready" ? { ...shown, windows: [...shown.windows] } : shown;
}

/** As the store's cells have it, which hold neither `code` nor when a failure was. */
function storedReading({ good, failure, ...row }: KeptReading): StoredReading {
	const { code: _, at: __, ...kept } = failure ?? {};
	return {
		...row,
		...(good === undefined ? {} : { good: { ...good, windows: [...good.windows] } }),
		...(failure === undefined ? {} : { failure: kept as NonNullable<StoredReading["failure"]> }),
	};
}

export function serveOverview(host: FacetHost<PiRoamPrincipal>): void {
	const readUsage = usageReadings();
	host.serve(
		Overview,
		({ workspace }, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			const store = self.get(Store, {});
			const runtime = self.registry(ServerRuntime);
			const kind = self.get(WorkspaceKindOf, { workspace }).kind;
			/** The session here, whose worker opens terminals; none on a start screen. */
			const sessionHere = () => (kind.value === SessionWorkspace.name ? sessionOf(workspace) : undefined);

			const reach = async ({ machine, folder }: LocationInput, ctx: Ctx): Promise<Found> => {
				const access = await placeReachNow(things, { workspace, machine }, caller, ctx);
				if (access.kind === "none") throw forbidden(access.denial.text, { message: access.denial.message });
				// Everything here runs commands, or reads beyond the session's folders: Use alone.
				if (access.kind !== "use")
					throw forbidden("overview: needs Use on the machine", { message: messages.message("needsUse") });
				let found: MachineHost | undefined;
				try {
					found = await reachMachine(things, keep.value, workspace, machine, ctx);
				} catch {
					ctx.abortSignal?.throwIfAborted();
				}
				if (found === undefined)
					throw invalid("args", `overview: machine ${machine} can't be reached`, {
						message: messages.message("unreachable"),
					});
				const placed = await placedFolder(found.env, folder, ctx);
				if (!placed.ok)
					throw invalid("args", `overview: no folder ${folder}`, {
						message: messages.message("noFolder", folder),
					});
				const answer = await machineAnswer(things, workspace, machine, caller, ctx);
				return {
					host: found,
					shell: shellIn(found.env, placed.value, ctx),
					thisDevice: (answer as { kind?: string } | undefined)?.kind === ThisDevice.name,
				};
			};
			const at = async (location: LocationInput, ctx: Ctx) => (await reach(location, ctx)).shell;

			/** The project a location belongs to: its repository's main checkout, else its folder. */
			const projectOf = async (shell: Shell, repository?: Git | null): Promise<string> => {
				if (repository != null) return repository.worktrees.find((tree) => tree.main)?.path ?? repository.root;
				const common = await shell.run(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"]);
				return common.code === 0 ? common.stdout.trim().replace(/[/\\]\.git$/, "") : shell.folder;
			};
			const projectKey = async (location: LocationInput, ctx: Ctx) => {
				const found = await reach(location, ctx);
				return { ...found, key: { machine: location.machine, project: await projectOf(found.shell) } };
			};
			const keptRun = async (key: { machine: string; project: string }, run: string, context: Context) => {
				const found = (await store.runs(key, context)).find((each) => each.run === run);
				if (found === undefined) throw invalid("args", `overview: no run ${run}`);
				return found;
			};
			const repository = async (shell: Shell): Promise<Git> => {
				const found = await git.readGit(shell);
				if (found === null)
					throw invalid("args", "overview: no repository", { message: messages.message("noRepository") });
				return found;
			};
			// Nobody's where there is no session.
			const access = self.get(SessionAccess, {
				session: sessionOf(workspace),
				callerKey: callerKey(principal),
			}).answer;
			const requireDraftAccess = () => {
				if (principal.kind !== "person" || !access.value?.ticks.includes("configure"))
					throw forbidden("overview: needs Configure to draft a commit message", {
						message: messages.message("commitNeedsConfigure"),
					});
			};
			const checkCommitBase = (
				repo: { branch: string; head: string },
				expected: { branch: string; head: string },
			) => {
				if (repo.branch !== expected.branch || repo.head !== expected.head)
					throw invalid("args", "overview: checkout changed", { message: messages.message("commitBaseChanged") });
			};
			const done = (output: string) => ({ output: output.slice(-4000) });
			const personKey = () => {
				if (principal.kind !== "person") throw forbidden("overview: only a person");
				return (caller as { person?: string }).person ?? principal.name;
			};
			/** Whose usage it is, to allow and to keep: a machine's sign-in, or the model provider's own in Pi Roam. */
			const usageOf = (provider: UsageProvider, machine: string, model: CommitModel | undefined) => {
				if (provider !== "google") return { person: personKey(), machine, provider };
				if (model === undefined || sessionHere() === undefined)
					throw invalid("args", "overview: a plan's usage is a session's model's");
				requireDraftAccess();
				return { person: personKey(), machine: model.provider, provider };
			};
			/** Whether the session has the plan now: numbers are kept by plan, and another session may have read them. */
			const hasPlan = (model: CommitModel, ctx: Ctx) =>
				runtime.value.host.root(
					async (root) =>
						(await root.get(PlanUsage, { session: sessionOf(workspace) })).held!(
							{ provider: model.provider },
							root,
						),
					withAbortSignal(AbortSignal.timeout(PLAN_MS), ctx),
				);
			/** Has the session's worker ask, which alone is given the plan's sign-in. Not ended by a reader who leaves. */
			const askPlan = async (model: CommitModel): Promise<Asked> =>
				runtime.value.host.root(
					async (root) => (await root.get(PlanUsage, { session: sessionOf(workspace) })).read!({ model }, root),
					withAbortSignal(AbortSignal.timeout(PLAN_MS), BACKGROUND_CONTEXT),
				);
			const readings = {
				readings: (signIn: { machine: string; provider: string }) => store.readings(signIn, BACKGROUND_CONTEXT),
				keepReadings: ({
					readings: rows,
					...signIn
				}: {
					machine: string;
					provider: string;
					readings: KeptReading[];
				}) => store.keepReadings({ ...signIn, readings: rows.map(storedReading) }, BACKGROUND_CONTEXT),
			};

			return {
				snapshot: async ({ at: location }, ctx) => {
					const found = await reach(location, ctx);
					const { shell } = found;
					const windows = found.host.platform === "windows";
					const repo = await git.readGit(shell);
					const key = { machine: location.machine, project: await projectOf(shell, repo) };
					const [hostname, repositories, editors, offered, saved, runs] = await Promise.all([
						shell.run(["uname", "-n"]),
						git.readRepositories(shell, repo),
						found.thisDevice && !windows ? readEditors(shell) : [],
						windows ? [] : offeredScripts(shell),
						store.scripts(key, ctx),
						store.runs(key, ctx),
					]);
					const names = new Set(saved.flatMap((script) => [script.name.toLowerCase(), script.command]));
					return {
						platform: found.host.platform,
						hostname: hostname.code === 0 ? hostname.stdout.trim() : "",
						git: repo,
						repositories,
						editors,
						thisDevice: found.thisDevice,
						scripts: [
							...saved.map((script) => ({ ...script, source: "saved" as const })),
							...offered.filter((script) => !names.has(script.name.toLowerCase()) && !names.has(script.command)),
						],
						runs: windows ? [] : await runStates(shell, runsFolder(found.host.uploads), runs),
					};
				},
				pullRequest: async ({ at: location }, ctx) => readPullRequest(await at(location, ctx)),
				checkout: async ({ at: location, branch, remote }, ctx) =>
					done(await git.checkout(await at(location, ctx), branch, remote)),
				createBranch: async ({ at: location, branch }, ctx) =>
					done(await git.createBranch(await at(location, ctx), branch)),
				addWorktree: async ({ at: location, branch }, ctx) => {
					const shell = await at(location, ctx);
					return { folder: await git.addWorktree(shell, await repository(shell), branch) };
				},
				bases: async ({ at: location }, ctx) => git.readBases(await at(location, ctx)),
				setBase: async ({ at: location, ref }, ctx) => {
					await git.setBase(await at(location, ctx), ref);
					return null;
				},
				init: async ({ at: location }, ctx) => done((await (await at(location, ctx)).must(["git", "init"])).stdout),
				draftCommit: async ({ at: location, model, expected }, ctx) => {
					requireDraftAccess();
					const shell = await at(location, ctx);
					const base = await git.commitBase(shell);
					checkCommitBase(base, expected);
					const changes = await git.commitContext(shell, base.oid);
					checkCommitBase(await git.commitBase(shell), expected);
					if (!changes)
						throw invalid("args", "overview: no changes", { message: messages.message("nothingToDo") });
					// Recheck machine Use before dispatch, not just before collecting the patch.
					await at(location, ctx);
					requireDraftAccess();
					const timeout = AbortSignal.timeout(40_000);
					const signal = ctx.abortSignal ? AbortSignal.any([ctx.abortSignal, timeout]) : timeout;
					try {
						return await runtime.value.host.root(
							async (root) => {
								const draft = await root.get(CommitDraft, { session: sessionOf(workspace) });
								return draft.generate({ model, changes }, root);
							},
							withAbortSignal(signal, ctx),
						);
					} catch {
						ctx.abortSignal?.throwIfAborted();
						throw invalid("args", "overview: commit message unavailable", {
							message: messages.message(timeout.aborted ? "commitDraftTimeout" : "commitDraftFailed"),
						});
					}
				},
				commit: async ({ at: location, message, push, expected }, ctx) => {
					if (message.trim() === "")
						throw invalid("args", "overview: empty commit message", {
							message: messages.message("commitMessageRequired"),
						});
					const shell = await at(location, ctx);
					const base = await git.commitBase(shell);
					if (expected !== undefined) checkCommitBase(base, expected);
					if (push && !(await git.canPush(shell, base.branch)))
						throw invalid("args", "overview: branch cannot be pushed", {
							message: messages.message("commitCannotPush"),
						});
					const made = await git.commit(shell, message);
					if (!push) return done(made);
					const current = await git.commitBase(shell);
					const matchesCommit = made
						.split("\n")
						.some(
							(line) =>
								line.startsWith(`[${current.branch} ${current.head}]`) ||
								line.startsWith(`[${current.branch} (root-commit) ${current.head}]`),
						);
					if (current.branch !== base.branch || !current.oid || current.oid === base.oid || !matchesCommit)
						throw invalid("args", "overview: committed locally but checkout changed", {
							message: messages.message("commitSavedNotPushed"),
						});
					let pushed: string;
					try {
						pushed = await git.push(shell);
					} catch {
						ctx.abortSignal?.throwIfAborted();
						throw invalid("args", "overview: committed locally but push failed", {
							message: messages.message("commitSavedPushFailed"),
						});
					}
					const after = await git.commitBase(shell);
					if (
						after.oid !== current.oid ||
						after.branch !== current.branch ||
						!git.confirmsPush(pushed, current.branch)
					)
						throw invalid("args", "overview: committed locally but push not confirmed", {
							message: messages.message("commitSavedPushUnconfirmed"),
						});
					return done(`${made}\n${pushed}`);
				},
				push: async ({ at: location }, ctx) => done(await git.push(await at(location, ctx))),
				pull: async ({ at: location }, ctx) => done(await git.pull(await at(location, ctx))),
				createPr: async ({ at: location, title, draft }, ctx) => {
					const shell = await at(location, ctx);
					await git.push(shell);
					const words = title === "" ? ["--fill"] : ["--title", title, "--body", ""];
					return done(await gh(shell, ["pr", "create", ...words, ...(draft ? ["--draft"] : [])]));
				},
				markReady: async ({ at: location, number }, ctx) =>
					done(await gh(await at(location, ctx), ["pr", "ready", String(number)])),
				merge: async ({ at: location, number, how }, ctx) =>
					done(await gh(await at(location, ctx), ["pr", "merge", String(number), `--${how}`])),
				openIn: async ({ at: location, editor }, ctx) => {
					const found = await reach(location, ctx);
					if (!found.thisDevice) throw forbidden("overview: editors open on This device only");
					await openEditor(found.shell, editor);
					return null;
				},
				saveScript: async ({ at: location, id, name, command }, ctx) => {
					const { key } = await projectKey(location, ctx);
					await store.saveScript({ ...key, id, name, command }, ctx);
					return null;
				},
				removeScript: async ({ at: location, id }, ctx) => {
					const { key } = await projectKey(location, ctx);
					await store.removeScript({ ...key, id }, ctx);
					return null;
				},
				runScript: async ({ at: location, name, command }, ctx) => {
					const { key, shell, host } = await projectKey(location, ctx);
					const place = { machine: location.machine, folder: shell.folder as FolderPath };
					const session = sessionHere();
					const ran =
						session === undefined
							? undefined
							: await runtime.value.host.root(
									async (root) =>
										(await root.get(ScriptTerminal, { session })).run!(
											{ location: place, name, command },
											root,
										),
									ctx,
								);
					if (ran?.kind === "ran") return { terminal: ran.terminal };
					if (ran === undefined ? hidesSomething(name + command) : ran.why === "hidden")
						throw invalid("args", "overview: hidden characters", {
							message: messages.message("hiddenCharacters"),
						});
					// No terminal to be had here: in the background, with a log.
					const run = uuidv7();
					const pid = await startRun(shell, runsFolder(host.uploads), run, command);
					await store.addRun({ ...key, run, name, command, pid, at: Date.now() }, ctx);
					return {};
				},
				stopRun: async ({ at: location, run }, ctx) => {
					const { key, shell } = await projectKey(location, ctx);
					await stopRun(shell, await keptRun(key, run, ctx));
					return null;
				},
				forgetRun: async ({ at: location, run }, ctx) => {
					const { key, shell, host } = await projectKey(location, ctx);
					const kept = await keptRun(key, run, ctx);
					const [state] = await runStates(shell, runsFolder(host.uploads), [kept]);
					if (state?.running) await stopRun(shell, kept);
					await forgetRun(shell, runsFolder(host.uploads), kept.run);
					await store.removeRun({ ...key, run }, ctx);
					return null;
				},
				runLog: async ({ at: location, run }, ctx) => {
					const { key, shell, host } = await projectKey(location, ctx);
					const kept = await keptRun(key, run, ctx);
					return { output: await readLog(shell, runsFolder(host.uploads), kept.run) };
				},
				servers: async ({ at: location }, ctx) => {
					const shell = await at(location, ctx);
					return readServers(shell, await rootOf(shell));
				},
				stopServer: async ({ at: location, pid }, ctx) => {
					const shell = await at(location, ctx);
					// Only a program still listening from below the folder: never a pid a page names alone.
					const listening = await readServers(shell, await rootOf(shell));
					if (!listening.some((server) => server.pid === pid))
						throw invalid("args", `overview: process ${pid} is no server of this folder`);
					await shell.run(["kill", "-TERM", String(pid)]);
					return null;
				},
				load: async ({ at: location }, ctx) => readLoad(await at(location, ctx)),
				usage: async ({ at: location, provider, model }, ctx) => {
					const since = Date.now();
					const found = await reach(location, ctx);
					const key = usageOf(provider, location.machine, model);
					if (!(await store.allowed(key, ctx)).on) return { kind: "off" };
					if (provider === "google" && !(await hasPlan(model!, ctx)))
						return { kind: "unavailable", why: "This session's model runs on no Google AI plan" };
					const place = { machine: key.machine, store: readings };
					const usage = await readUsage(
						provider === "google"
							? { ...place, provider, ask: () => askPlan(model!) }
							: { ...place, provider, host: usageMachine(found.host, TOOLS) },
						{ signal: ctx.abortSignal, since },
					);
					// A read can take a while, and the person may have stopped it meanwhile.
					return (await store.allowed(key, ctx)).on ? shownUsage(usage) : { kind: "off" };
				},
				allowUsage: async ({ at: location, provider, model, on }, ctx) => {
					await reach(location, ctx);
					await store.allow({ ...usageOf(provider, location.machine, model), on }, ctx);
					return null;
				},
			};
		},
		{ admit: admitPresent },
	);
}

async function rootOf(shell: Shell): Promise<string> {
	const top = await shell.run(["git", "rev-parse", "--show-toplevel"]);
	return top.code === 0 ? top.stdout.trim() : shell.folder;
}

const NOT_HERE: Admission<never> = deny("overview: not a person present here", messages.message("needsUse"));
const PRESENT: Admission<Record<string, never>> = allow({});

/** A person present at the place: the card is people's, never an agent's. */
function admitPresent(
	{ workspace }: { readonly workspace: WorkspaceId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const answers = givesTo(self, workspace, callerOfPrincipal(principal));
	return self.derive([answers], ([given]) =>
		principal.kind === "person" && Object.hasOwn(given, workspace) ? PRESENT : NOT_HERE,
	);
}
