// The server facet: `Usage { machine }`. Every call reads anew what the person may do with the machine at Pi, and
// answers from what is kept in memory: a machine's history a minute, a subscription's limits as long.

import {
	type Admission,
	allow,
	type Ctx,
	constant,
	contribute,
	defineFacet,
	deny,
	forbidden,
	invalid,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { callerOfPrincipal, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	checkMachine,
	MachineConnections,
	type MachineHost,
	machineAnswer,
	reachMachine,
} from "@earendil-works/pi-roam/v1/server/environments";
import { Histories } from "./histories.ts";
import { hasSignIn, readLimits } from "./limits.ts";
import { messages } from "./messages.ts";
import { type Account, type History, type Limits, Usage } from "./own.ts";
import { usagePlugin } from "./plugin.ts";
import { PriceList } from "./price-list.ts";
import { reportOf } from "./report.ts";
import { Store, serveStore } from "./store.ts";

/** How long an answer stands without being asked for anew, and with (the limits' servers count their requests). */
const KEPT_MS = 60_000;
const FRESH_MS = 10_000;
/** How long a call waits for a read before it tells how far it is. */
const WAIT_MS = 1500;

const PERSON: Admission<Record<string, never>> = allow({});
const NOBODY = deny("usage: people only");

export default defineFacet((host) => {
	serveStore(host);
	const histories = new Histories();
	const prices = new PriceList();
	const limits = new Map<string, { readonly at: number; readonly limits: Limits }>();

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
					const found = await reach(ctx);
					if (!(await hasSignIn(found.host, account, ctx))) return { kind: "none" };
					if (!(await store.allowed({ person: personOf(), machine, account }, ctx))) return { kind: "off" };
					const key = `${machine}\n${account}`;
					const kept = limits.get(key);
					if (kept !== undefined && Date.now() - kept.at < (fresh ? FRESH_MS : KEPT_MS)) return kept.limits;
					const read = await readLimits(found.host, account, ctx);
					limits.set(key, { at: Date.now(), limits: read });
					return read;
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
});

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

function isTimeZone(name: string): boolean {
	try {
		new Intl.DateTimeFormat("en", { timeZone: name });
		return true;
	} catch {
		return false;
	}
}
