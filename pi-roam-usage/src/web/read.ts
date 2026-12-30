// What the page asks of each machine: its history until it is read, and its accounts' limits.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { type Held, useAction, useHeldEach } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";
import { ACCOUNTS, type Account, type History, type Limits, type Range, type Report, Usage } from "../own.ts";

type Reader = Held<typeof Usage>["plain"];
const NO_READ = [] as const;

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
	/** The bytes read and to read on the machines still at it. */
	readonly reading: { readonly done: number; readonly total: number } | undefined;
	readonly troubles: ReadonlyMap<MachineId, Trouble>;
	readonly refresh: () => void;
};

/** `report`: the last one of the key, also while the next is read. */
type Answer = { readonly now: History | { readonly words: string }; readonly report: Report | undefined };
type Answers = { readonly key: string; readonly of: ReadonlyMap<MachineId, Answer> };

export function useHistories(machines: readonly MachineId[], range: Range | undefined): Histories {
	const { readers, errors } = useReaders(machines);
	const action = useAction();
	const [turn, setTurn] = useState(0);
	const [answers, setAnswers] = useState<Answers>({ key: "", of: new Map() });
	const [last, setLast] = useState<ReadonlyMap<MachineId, Report>>(new Map());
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
		if (now.reading === undefined) setLast(now.reports);
	}, [now]);
	const kept = useMemo(() => new Map([...last].filter(([machine]) => machines.includes(machine))), [last, machines]);
	return { ...now, reports: now.reading === undefined ? now.reports : kept, refresh };
}

export type AccountLimits = {
	readonly machine: MachineId;
	readonly account: Account;
	readonly limits: Limits | { readonly kind: "refused"; readonly words: string };
};

export type AllLimits = {
	/** `undefined` until every machine answered once. */
	readonly accounts: readonly AccountLimits[] | undefined;
	readonly pending: boolean;
	readonly refresh: () => void;
	readonly allow: (machine: MachineId, account: Account, on: boolean) => void;
};

export function useLimits(machines: readonly MachineId[], shown: boolean): AllLimits {
	const { readers, errors } = useReaders(machines);
	const action = useAction();
	const [turn, setTurn] = useState(0);
	const [answers, setAnswers] = useState<ReadonlyMap<string, AccountLimits>>(new Map());
	const refresh = useCallback(() => setTurn((now) => now + 1), []);
	const ask = useEffectEvent(async (machine: MachineId, reader: Reader, account: Account, fresh: boolean) => {
		const result = await action.overlap((ctx: Context) => reader.limits({ account, fresh }, ctx));
		const limits = result.kind === "done" ? result.value : { kind: "refused" as const, words: result.error };
		setAnswers((before) => new Map(before).set(`${machine}\n${account}`, { machine, account, limits }));
	});
	useEffect(() => {
		if (!shown) return;
		for (const [machine, reader] of readers)
			for (const account of ACCOUNTS) void ask(machine, reader, account, turn > 0);
	}, [readers, shown, turn]);
	const accounts = useMemo(() => {
		const found = ACCOUNTS.flatMap((account) =>
			machines.map((machine) => ({ machine, answer: answers.get(`${machine}\n${account}`) })),
		);
		if (found.some(({ machine, answer }) => answer === undefined && !errors.has(machine))) return undefined;
		return found.flatMap(({ answer }) => (answer === undefined ? [] : [answer]));
	}, [answers, errors, machines]);
	const allow = (machine: MachineId, account: Account, on: boolean) => {
		const reader = readers.get(machine);
		if (reader === undefined) return;
		void action
			.run((ctx) => reader.allow({ account, on }, ctx))
			.then((result) => (result.kind === "done" ? ask(machine, reader, account, false) : undefined));
	};
	return { accounts, pending: action.pending, refresh, allow };
}
