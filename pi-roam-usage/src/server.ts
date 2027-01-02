// The server facet: `Usage { machine }`. Every call reads anew what the person may do with the machine at Pi, and
// answers a machine's history from what is kept in memory, a minute long, and a subscription's limits from the readings
// shared with Overview (`limits.ts`).

import {
	type Admission,
	allow,
	appendedPath,
	BACKGROUND_CONTEXT,
	type Ctx,
	constant,
	contribute,
	defineFacet,
	deny,
	forbidden,
	type Host,
	invalid,
	type PiRoamPrincipal,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { ModelProvider, type ProviderId } from "@earendil-works/pi-roam/v1/providers";
import {
	callerOfPrincipal,
	formatUserAgent,
	type InterfaceHolder,
	OneThing,
	ServerRuntime,
	Things,
	thingAs,
} from "@earendil-works/pi-roam/v1/server";
import {
	checkMachine,
	MachineConnections,
	type MachineHost,
	machineAnswer,
	reachMachine,
} from "@earendil-works/pi-roam/v1/server/environments";
import { type Asked, askGooglePlan, hasSignIn, usageMachine, usageReadings } from "@firstpick/pi-utils/usage-limits";
import { Histories } from "./histories.ts";
import { limitsOf, readingsIn } from "./limits.ts";
import { messages } from "./messages.ts";
import { type Account, type History, type Limits, PlanLimits, Usage } from "./own.ts";
import { usagePlugin } from "./plugin.ts";
import { PriceList } from "./price-list.ts";
import { reportOf } from "./report.ts";
import { Store, serveStore } from "./store.ts";

/** How long a history stands without being asked for anew, and with. */
const KEPT_MS = 60_000;
const FRESH_MS = 10_000;
/** How long a call waits for a read before it tells how far it is. */
const WAIT_MS = 1500;

const TOOLS = { background: BACKGROUND_CONTEXT, withSignal: withAbortSignal, below: appendedPath };
/** pi-ai's id of the provider whose requests count against the plan's monthly allowance. */
const GOOGLE_PLAN = "google-ai-ultra";
/** How long authorizing a provider's sign-in may take, in ms. */
const AUTH_MS = 20_000;

const PERSON: Admission<Record<string, never>> = allow({});
const NOBODY = deny("usage: people only");

export default defineFacet((host) => {
	serveStore(host);
	const histories = new Histories();
	const prices = new PriceList();
	const readLimits = usageReadings();

	// Reads this device as the plugin starts, with Pi Roam or when it is turned on, so the page has its answer or finds
	// the read under way. Other machines wait until someone asks: reaching one connects to it.
	contribute(host, usagePlugin.id("start"), (self) => {
		const things = self.get(Things, {});
		const machines = self.registry(MachineConnections);
		const store = self.get(Store, {});
		self.open(
			async () => histories.begin(),
			() => histories.end(),
		);
		self.on(self.get(OneThing, { kind: ThisDevice.name }).thing, async ({ value: device }, ctx) => {
			// Not made yet.
			if (device === "") return;
			const found = await reachMachine(things, machines.value, await things.pi({}, ctx), device, ctx);
			// A throw has this called again after a while.
			if (found === undefined) throw new Error("usage: this device can't be reached yet");
			histories.read(device, { host: found, own: true }, KEPT_MS);
			await prices.known(store, ctx);
		});
	});

	host.serve(
		Usage,
		({ machine }, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const things = self.get(Things, {});
			const machines = self.registry(MachineConnections);
			const store = self.get(Store, {});

			const reach = async (ctx: Ctx<PiRoamPrincipal>): Promise<{ host: MachineHost; own: boolean }> => {
				const pi = await things.pi({}, ctx);
				const answer = await machineAnswer(things, pi, machine, caller, ctx);
				checkMachine(machine, caller, answer);
				let found: MachineHost | undefined;
				try {
					found = await reachMachine(things, machines.value, pi, machine, ctx);
				} catch {
					ctx.abortSignal?.throwIfAborted();
				}
				if (found === undefined)
					throw invalid("args", `usage: machine ${machine} can't be reached`, {
						message: messages.message("unreachable"),
					});
				return { host: found, own: (answer as { kind?: string } | undefined)?.kind === ThisDevice.name };
			};

			const personOf = (): string => {
				if (caller.kind !== "person" || principal.kind !== "person") throw forbidden("usage: people only");
				return caller.person;
			};

			return {
				history: async ({ range, until, timeZone, fresh, shown }, ctx): Promise<History> => {
					if (!isTimeZone(timeZone)) throw invalid("args", "usage: no such time zone");
					const found = await reach(ctx);
					const held = histories.read(machine, found, fresh ? FRESH_MS : KEPT_MS);
					// The last answer at once, and the next when it is there.
					if (held.job !== undefined && (fresh || shown || held.answer === undefined))
						await Promise.race([held.job, pause(WAIT_MS)]);
					const newer = held.job !== undefined;
					if (newer && (fresh || shown || held.answer === undefined))
						return { kind: "reading", done: held.done, total: held.total };
					if (held.failed !== undefined || held.answer === undefined)
						return { kind: "failed", why: held.failed ?? "failed" };
					const listed = await prices.known(store, ctx);
					return { kind: "ready", report: reportOf(held.answer, { range, until, timeZone }, listed), newer };
				},
				limits: async ({ account, fresh }, ctx): Promise<Limits> => {
					const since = Date.now();
					const host = usageMachine((await reach(ctx)).host, TOOLS);
					const key = { person: personOf(), machine, account };
					if (!(await store.allowed(key, ctx)))
						return { kind: (await hasSignIn(host, account, ctx.abortSignal)) ? "off" : "none" };
					const answer = await readLimits(
						{ machine, provider: account, host, store: readingsIn(store, BACKGROUND_CONTEXT) },
						{ signal: ctx.abortSignal, since, fresh },
					);
					// A read can take a while, and the person may have stopped it meanwhile.
					return (await store.allowed(key, ctx)) ? limitsOf(answer) : { kind: "off" };
				},
				allow: async ({ account, on }: { account: Account; on: boolean }, ctx) => {
					await reach(ctx);
					await store.allow({ person: personOf(), machine, account, on }, ctx);
					return null;
				},
			};
		},
		{ admit: (_params, principal) => constant(principal.kind === "person" ? PERSON : NOBODY) },
	);

	host.serve(
		PlanLimits,
		(_params, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const things = self.get(Things, {});
			const store = self.get(Store, {});
			const runtime = self.registry(ServerRuntime);
			const asProvider = thingAs(self, ModelProvider);

			const personOf = (): string => {
				if (caller.kind !== "person" || principal.kind !== "person") throw forbidden("usage: people only");
				return caller.person;
			};

			const checkPlan = async (provider: ProviderId, ctx: Ctx<PiRoamPrincipal>) => {
				personOf();
				const pi = await things.pi({}, ctx);
				const held = await asProvider({ workspace: pi, thing: provider }, ctx);
				try {
					if (!held.granted.has("manage")) throw forbidden("usage: needs Manage on the model provider");
					return { pi, isGoogle: held.info.value.providerType === GOOGLE_PLAN };
				} finally {
					held.release();
				}
			};

			return {
				limits: async ({ provider, fresh }, ctx): Promise<Limits> => {
					const since = Date.now();
					const { pi, isGoogle } = await checkPlan(provider, ctx);
					if (!isGoogle) return { kind: "none" };
					const key = { person: personOf(), machine: provider, account: "google" };
					if (!(await store.allowed(key, ctx))) return { kind: "off" };
					const answer = await readLimits(
						{
							machine: provider,
							provider: "google",
							ask: () => askGoogleProvider(runtime.value.host, asProvider, pi, provider),
							store: readingsIn(store, BACKGROUND_CONTEXT),
						},
						{ signal: ctx.abortSignal, since, fresh },
					);
					// A read can take a while, and the person may have stopped it meanwhile.
					return (await store.allowed(key, ctx)) ? limitsOf(answer) : { kind: "off" };
				},
				allow: async ({ provider, on }, ctx) => {
					const { isGoogle } = await checkPlan(provider, ctx);
					if (!isGoogle) return null;
					await store.allow({ person: personOf(), machine: provider, account: "google", on }, ctx);
					return null;
				},
			};
		},
		{ admit: (_params, principal) => constant(principal.kind === "person" ? PERSON : NOBODY) },
	);
});

/** Authorizes a Google AI Ultra plan provider on the server and asks Google for its monthly allowance. */
async function askGoogleProvider(
	host: Host<PiRoamPrincipal>,
	asProvider: InterfaceHolder<typeof ModelProvider>,
	workspace: WorkspaceId,
	provider: ProviderId,
): Promise<Asked> {
	try {
		const auth = await host.root(
			async (root) => {
				const held = await asProvider({ workspace, thing: provider }, root);
				try {
					if (held.info.value.providerType !== GOOGLE_PLAN || held.authorize === undefined)
						throw new Error("no Google AI plan");
					return await held.authorize({}, root);
				} finally {
					held.release();
				}
			},
			withAbortSignal(AbortSignal.timeout(AUTH_MS), BACKGROUND_CONTEXT),
		);
		const sent = Object.entries(auth.auth.headers ?? {}).filter(
			(entry): entry is [string, string] => typeof entry[1] === "string",
		);
		if (!sent.some(([name]) => name.toLowerCase() === "authorization"))
			return { kind: "failed", why: "The plan's sign-in in Pi Roam couldn't be used", code: "expired" };
		return await askGooglePlan(fetch, {
			headers: { ...Object.fromEntries(sent), "user-agent": formatUserAgent({ client: "pi-roam" }) },
			...(auth.auth.baseUrl === undefined ? {} : { baseUrl: auth.auth.baseUrl }),
		});
	} catch {
		// Never the error's words: one of a provider may quote its sign-in.
		return { kind: "failed", why: "The plan's sign-in in Pi Roam couldn't be used", code: "expired" };
	}
}

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

function isTimeZone(name: string): boolean {
	try {
		new Intl.DateTimeFormat("en", { timeZone: name });
		return true;
	} catch {
		return false;
	}
}
