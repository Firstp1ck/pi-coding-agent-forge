// What the page asks of each machine: its history until it is read, and its accounts' limits.

import type { Context, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { ModelProvider, type ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { type Action, type Held, useAction, useHeld, useHeldEach, useThings } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import {
	ACCOUNTS,
	type Account,
	type History,
	type Limits,
	PlanLimits,
	type Range,
	type Report,
	Usage,
} from "../own.ts";

type Reader = Held<typeof Usage>["plain"];
type PlanReader = Held<typeof PlanLimits>["plain"];
const NO_READ = [] as const;
const NO_PARAMS = {};

/** Each machine's object while it can be asked, and why one can't. */
function useReaders(machines: readonly MachineId[]) {
	const params = useMemo(() => machines.map((machine) => ({ machine })), [machines]);
	const holds = useHeldEach(Usage, params, NO_READ);
	return useMemo(() => {
		const readers = new Map<MachineId, Reader>();
		const errors = new Map<MachineId, string>();
		for (const [place, hold] of holds.entries()) {
			const machine = machines[place];
			if (machine === undefined) continue;
			if (hold.kind === "ready") readers.set(machine, hold.held.plain);
			else if (hold.kind === "failed") errors.set(machine, hold.error);
			else if (hold.kind === "unavailable") errors.set(machine, hold.why ?? "");
		}
		return { readers, errors };
	}, [holds, machines]);
}

export type Trouble = "node" | "failed" | { readonly words: string };

export type Histories = {
	/** The machines' reports, all of one range; the last ones until the next are there. */
	readonly reports: ReadonlyMap<MachineId, Report>;
	/** The range the reports are of. */
	readonly of: Range | undefined;
	/** The reports are of another range than the one asked for, or leave out a machine that hasn't answered yet. */
	readonly stale: boolean;
	/** The bytes read and to read on the machines still at it. */
	readonly reading: { readonly done: number; readonly total: number } | undefined;
	readonly troubles: ReadonlyMap<MachineId, Trouble>;
	/** Machines the reports shown leave out, as their last read failed, while they are read again. */
	readonly missing: readonly MachineId[];
	readonly refresh: () => void;
};

/** `report`: the last one of the key, also while the next is read. */
type Answer = { readonly now: History | { readonly words: string }; readonly report: Report | undefined };
/** What was shown last, and which machines and range it answered for. */
type Last = Pick<Histories, "reports" | "of"> & { readonly machines: readonly MachineId[] };
type Answers = { readonly key: string; readonly of: ReadonlyMap<MachineId, Answer> };

export function useHistories(machines: readonly MachineId[], range: Range | undefined): Histories {
	const { readers, errors } = useReaders(machines);
	const action = useAction();
	const [turn, setTurn] = useState(0);
	const [answers, setAnswers] = useState<Answers>({ key: "", of: new Map() });
	const [last, setLast] = useState<Last>({ reports: new Map(), of: undefined, machines: [] });
	const refresh = useCallback(() => setTurn((now) => now + 1), []);
	const key = `${range}:${turn}`;
	const ask = useEffectEvent((reader: Reader, asked: Range, until: number, how: { fresh: boolean; shown: boolean }) =>
		action.overlap((ctx: Context) => {
			const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
			return reader.history({ range: asked, until, timeZone, ...how }, ctx);
		}),
	);
	useEffect(() => {
		if (range === undefined) return;
		let live = true;
		// One end for all machines: their hours and days are the same.
		const until = Date.now();
		const read = async (machine: MachineId, reader: Reader) => {
			let report: Report | undefined;
			for (let fresh = turn > 0; live; fresh = false) {
				const result = await ask(reader, range, until, { fresh, shown: report !== undefined });
				if (!live) return;
				const answer = result.kind === "done" ? result.value : { words: result.error };
				if ("kind" in answer && answer.kind === "ready") report = answer.report;
				const kept = { now: answer, report };
				setAnswers((before) => ({
					key,
					of: new Map(before.key === key ? before.of : []).set(machine, kept),
				}));
				const more = "kind" in answer && (answer.kind === "reading" || (answer.kind === "ready" && answer.newer));
				if (!more) return;
			}
		};
		for (const [machine, reader] of readers) void read(machine, reader);
		return () => {
			live = false;
		};
	}, [readers, range, turn, key]);
	const now = useMemo(() => {
		const reports = new Map<MachineId, Report>();
		const troubles = new Map<MachineId, Trouble>([...errors].map(([machine, words]) => [machine, { words }]));
		const counts = { done: 0, total: 0 };
		let waiting = false;
		for (const machine of machines) {
			const answer = answers.key === key ? answers.of.get(machine) : undefined;
			if (answer === undefined) waiting ||= !errors.has(machine);
			else {
				const { now: is, report } = answer;
				if (report !== undefined) reports.set(machine, report);
				if (!("kind" in is)) troubles.set(machine, is);
				else if (is.kind === "failed") troubles.set(machine, is.why);
				else if (report === undefined && is.kind === "reading") {
					waiting = true;
					counts.done += is.done;
					counts.total += is.total;
				}
			}
		}
		return { reports, troubles, reading: waiting ? counts : undefined };
	}, [answers, errors, key, machines]);
	// Kept while the next are read, so the page changes once instead of going blank.
	useEffect(() => {
		if (now.reading === undefined) setLast({ reports: now.reports, of: range, machines });
	}, [now, range, machines]);
	const kept = useMemo(
		() => new Map([...last.reports].filter(([machine]) => machines.includes(machine))),
		[last, machines],
	);
	if (now.reading === undefined) return { ...now, of: range, stale: false, missing: [], refresh };
	const stale = last.of !== range || machines.some((machine) => !last.machines.includes(machine));
	const missing = stale ? [] : machines.filter((machine) => !kept.has(machine) && !now.troubles.has(machine));
	return { ...now, reports: kept, of: last.of, stale, missing, refresh };
}

/** How often the page looks whether a limit's next try is due. */
const RETRY_MS = 10_000;

const machineKey = (machine: MachineId, account: Account) => `machine\n${machine}\n${account}`;
const planKey = (provider: ProviderId) => `plan\n${provider}`;

export type LimitAnswer = Limits | { readonly kind: "refused"; readonly words: string };

export type AccountLimits =
	| {
			readonly kind: "machine";
			readonly machine: MachineId;
			readonly account: Account;
			readonly limits: LimitAnswer;
	  }
	| {
			readonly kind: "plan";
			readonly provider: ProviderId;
			readonly name: string;
			readonly account: "google";
			readonly limits: LimitAnswer;
	  };

export type AllLimits = {
	/** `undefined` until every machine and plan answered once. */
	readonly accounts: readonly AccountLimits[] | undefined;
	/** Whether a permission is being changed; a read alone leaves the buttons for it usable. */
	readonly pending: boolean;
	/** Whether the person manages any model provider that may carry a plan's limits. */
	readonly hasPlans: boolean;
	readonly refresh: () => void;
	readonly allow: (entry: AccountLimits, on: boolean) => void;
};

export function useLimits(pi: WorkspaceId, machines: readonly MachineId[], shown: boolean): AllLimits {
	const { readers, errors } = useReaders(machines);
	const listed = useThings(pi, { kind: ModelProvider });
	const plans = useMemo(
		() =>
			listed.kind === "ready"
				? listed.rows
						.filter((row) => row.ticks.includes("manage") && row.blocked === null)
						.map((row) => ({ provider: row.thing as ProviderId, name: row.name }))
				: [],
		[listed],
	);
	const planHold = useHeld(PlanLimits, shown && plans.length > 0 ? NO_PARAMS : undefined, NO_READ);
	const planReader = planHold.kind === "ready" ? planHold.held.plain : undefined;
	const planError =
		planHold.kind === "failed" ? planHold.error : planHold.kind === "unavailable" ? (planHold.why ?? "") : undefined;
	const changes = useAction();
	const reads = useAction();
	const [turn, setTurn] = useState(0);
	const [answers, setAnswers] = useState<ReadonlyMap<string, AccountLimits>>(new Map());
	/** The newest read under way of each entry. */
	const asking = useRef(new Map<string, object>());
	const refresh = useCallback(() => setTurn((now) => now + 1), []);
	/** Only the newest read of an entry counts: an older one may have begun before its permission changed. */
	const ask = async (
		key: string,
		by: Action,
		read: (ctx: Context) => Promise<Limits>,
		entryOf: (limits: LimitAnswer) => AccountLimits,
	) => {
		const own = {};
		asking.current.set(key, own);
		const result = await by.overlap(read);
		if (asking.current.get(key) !== own) return;
		asking.current.delete(key);
		const entry = entryOf(result.kind === "done" ? result.value : { kind: "refused", words: result.error });
		setAnswers((before) => new Map(before).set(key, entry));
	};
	const askMachine = useEffectEvent(
		(machine: MachineId, reader: Reader, account: Account, fresh: boolean, by: Action = reads) =>
			ask(
				machineKey(machine, account),
				by,
				(ctx) => reader.limits({ account, fresh }, ctx),
				(limits) => ({ kind: "machine", machine, account, limits }),
			),
	);
	const askPlan = useEffectEvent(
		(provider: ProviderId, name: string, reader: PlanReader, fresh: boolean, by: Action = reads) =>
			ask(
				planKey(provider),
				by,
				(ctx) => reader.limits({ provider, fresh }, ctx),
				(limits) => ({ kind: "plan", provider, name, account: "google", limits }),
			),
	);
	useEffect(() => {
		if (!shown) return;
		for (const [machine, reader] of readers)
			for (const account of ACCOUNTS) void askMachine(machine, reader, account, turn > 0);
	}, [readers, shown, turn]);
	useEffect(() => {
		if (!shown || planReader === undefined) return;
		for (const { provider, name } of plans) void askPlan(provider, name, planReader, turn > 0);
	}, [planReader, plans, shown, turn]);
	const accounts = useMemo(() => {
		if (listed.kind === "loading") return undefined;
		const machineEntries = ACCOUNTS.flatMap((account) =>
			machines.map((machine) => ({ machine, answer: answers.get(machineKey(machine, account)) })),
		);
		if (machineEntries.some(({ machine, answer }) => answer === undefined && !errors.has(machine))) return undefined;
		const planEntries = plans.map(({ provider, name }) => ({
			provider,
			name,
			answer: answers.get(planKey(provider)),
		}));
		if (planEntries.some(({ answer }) => answer === undefined && planError === undefined)) return undefined;
		const allMachines = machineEntries.flatMap(({ answer }) => (answer === undefined ? [] : [answer]));
		const allPlans = planEntries.map(
			({ provider, name, answer }): AccountLimits =>
				answer === undefined
					? {
							kind: "plan",
							provider,
							name,
							account: "google",
							limits: { kind: "refused", words: planError ?? "" },
						}
					: answer.kind === "plan"
						? { ...answer, name }
						: answer,
		);
		return [...allMachines, ...allPlans];
	}, [answers, errors, listed.kind, machines, planError, plans]);
	const retry = useEffectEvent(() => {
		if (document.visibilityState === "hidden") return;
		for (const entry of accounts ?? []) {
			const key = entry.kind === "machine" ? machineKey(entry.machine, entry.account) : planKey(entry.provider);
			if (asking.current.has(key)) continue;
			if (!("next" in entry.limits) || entry.limits.next === undefined || entry.limits.next > Date.now()) continue;
			// `fresh`, or numbers that still stand are answered with their old failure.
			if (entry.kind === "machine") {
				const reader = readers.get(entry.machine);
				if (reader !== undefined) void askMachine(entry.machine, reader, entry.account, true);
			} else if (planReader !== undefined) void askPlan(entry.provider, entry.name, planReader, true);
		}
	});
	useEffect(() => {
		if (!shown) return;
		const timer = setInterval(retry, RETRY_MS);
		return () => clearInterval(timer);
	}, [shown]);
	const allow = (entry: AccountLimits, on: boolean) => {
		if (entry.kind === "machine") {
			const reader = readers.get(entry.machine);
			if (reader === undefined) return;
			void changes
				.run((ctx) => reader.allow({ account: entry.account, on }, ctx))
				.then((result) =>
					result.kind === "done" ? askMachine(entry.machine, reader, entry.account, false, changes) : undefined,
				);
			return;
		}
		if (planReader === undefined) return;
		void changes
			.run((ctx) => planReader.allow({ provider: entry.provider, on }, ctx))
			.then((result) =>
				result.kind === "done" ? askPlan(entry.provider, entry.name, planReader, false, changes) : undefined,
			);
	};
	const hasPlans =
		accounts === undefined
			? plans.length > 0
			: accounts.some((entry) => entry.kind === "plan" && entry.limits.kind !== "none");
	return { accounts, hasPlans, pending: changes.pending, refresh, allow };
}
