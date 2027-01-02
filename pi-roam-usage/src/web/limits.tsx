// Limits: what is left of each subscription, and how that compares with the time left until it starts again.

import { Button, EmptyState } from "@earendil-works/elanor-react";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { Fragment, useEffect, useState } from "react";
import { ACCOUNTS, type Account, type Limit, type Source } from "../own.ts";
import { Mark } from "./mark.tsx";
import type { AccountLimits, AllLimits } from "./read.ts";
import styles from "./usage.module.css";
import { NAMES, type Words } from "./words.ts";

const ASKS = {
	codex: "asksCodex",
	claude: "asksClaude",
	antigravity: "asksAntigravity",
	google: "asksGoogle",
} as const;
const ORDER = [...ACCOUNTS, "google"] as const;
const DEFAULT_GOOGLE_NAME = "Google AI Ultra plan";

export function LimitsView({
	limits,
	only,
	nameOf,
	words,
}: {
	readonly limits: AllLimits;
	readonly only: Source | undefined;
	/** A machine's name, where more than one is shown. */
	readonly nameOf: ((machine: MachineId) => string) | undefined;
	readonly words: Words;
}) {
	const { t } = words;
	if (limits.accounts === undefined) return null;
	const accounts = once(limits.accounts).filter(
		(entry) =>
			entry.limits.kind !== "none" &&
			(only === undefined || (entry.kind === "plan" ? only === "pi-roam" : only === entry.account)),
	);
	const visiblePlans = accounts.filter((entry) => entry.kind === "plan").length;
	if (accounts.length === 0)
		return (
			<EmptyState.Root>
				<EmptyState.Body>
					<EmptyState.Copy>
						<EmptyState.Title level={3}>{t("noAccounts")}</EmptyState.Title>
						<p>{t("noAccountsHint")}</p>
					</EmptyState.Copy>
				</EmptyState.Body>
			</EmptyState.Root>
		);
	return ORDER.map((account) => (
		<Fragment key={account}>
			{accounts
				.filter((each) => each.account === account)
				.map((each) => (
					<AccountView
						allow={(on) => limits.allow(each, on)}
						key={each.kind === "plan" ? `plan:${each.provider}` : `machine:${each.machine}`}
						label={
							each.kind === "plan"
								? visiblePlans > 1 ||
									(each.name !== "" && each.name !== DEFAULT_GOOGLE_NAME && each.name !== "Google AI")
									? each.name
									: undefined
								: nameOf?.(each.machine)
						}
						of={each}
						pending={limits.pending}
						words={words}
					/>
				))}
		</Fragment>
	));
}

/** One subscription signed in on two machines says the same on both: shown once. */
function once(accounts: readonly AccountLimits[]): readonly AccountLimits[] {
	const seen = new Set<string>();
	return accounts.filter(({ account, limits }) => {
		if (limits.kind !== "ready" || limits.limits.every(({ resetsAt }) => resetsAt === 0)) return true;
		const said = JSON.stringify([account, limits.limits.map(({ id, used, resetsAt }) => [id, used, resetsAt])]);
		return !seen.has(said) && seen.add(said);
	});
}

function AccountView({
	of: { account, limits },
	label,
	allow,
	pending,
	words,
}: {
	readonly of: AccountLimits;
	readonly label: string | undefined;
	readonly allow: (on: boolean) => void;
	readonly pending: boolean;
	readonly words: Words;
}) {
	const { t } = words;
	const name = account === "claude" ? "Claude" : account === "google" ? "Google AI" : NAMES[account];
	const now = useNow();
	return (
		<section className={styles.account} data-usage-account={account}>
			<div className={styles.headed}>
				<h3 className={styles.heading}>
					<Mark source={account} />
					{name}
					{label === undefined ? null : <span className={styles.quiet}>{label}</span>}
				</h3>
				{limits.kind === "off" || limits.kind === "refused" ? null : (
					<Button
						aria-label={t("stopOf", name)}
						density="compact"
						disabled={pending}
						hierarchy="tertiary"
						onClick={() => allow(false)}
						semantic="neutral"
					>
						{t("stop")}
					</Button>
				)}
			</div>
			{limits.kind === "ready" ? (
				<>
					{limits.limits.map((limit) => (
						<LimitView account={account} key={limit.id} limit={limit} now={now} words={words} />
					))}
					{limits.failed === undefined ? null : (
						<p className={styles.quiet} data-usage-kept>
							{`${t("asOf", words.moment(limits.at))} ${t(limits.failed)}${again(limits.next, words)}`}
						</p>
					)}
				</>
			) : (
				<div className={styles.card} data-usage-limits={limits.kind}>
					<p>
						{limits.kind === "off"
							? t(ASKS[account])
							: limits.kind === "unavailable"
								? `${t(limits.why)}${again(limits.next, words)}`
								: limits.kind === "refused"
									? limits.words
									: null}
					</p>
					{limits.kind === "off" ? (
						<Button
							aria-label={t("allowOf", name)}
							disabled={pending}
							hierarchy="secondary"
							onClick={() => allow(true)}
						>
							{t("allow")}
						</Button>
					) : null}
				</div>
			)}
		</section>
	);
}

/** When they are asked for again, for a failure that passes by itself. */
const again = (next: number | undefined, { t, moment }: Words) =>
	next === undefined ? "" : ` ${t("next", moment(next))}`;

/** Within this much of each other, use and time run alike. */
const ALIKE = 0.02;

function LimitView({
	limit,
	account,
	now,
	words,
}: {
	readonly limit: Limit;
	readonly account: Account | "google";
	readonly now: number;
	readonly words: Words;
}) {
	const { t } = words;
	const kind = t(limit.kind === "other" ? "limit" : limit.kind);
	// Claude names a model's weekly limit by the model alone.
	const name = limit.scope === undefined ? kind : account === "claude" ? limit.scope : t("scoped", limit.scope, kind);
	const left = 1 - limit.used / 100;
	const remaining = limit.resetsAt - now;
	const time =
		limit.resetsAt === 0 || limit.seconds === 0 || remaining <= 0
			? undefined
			: Math.min(1, remaining / (limit.seconds * 1000));
	const pace =
		time === undefined ? undefined : left - time > ALIKE ? "slower" : time - left > ALIKE ? "faster" : "even";
	return (
		<div className={styles.card} data-pace={pace} data-usage-limit={limit.id}>
			<div className={styles.left}>
				<span>{name}</span>
				<p>
					<b>{words.percent(left)}</b> {t("left")}
					{pace === undefined ? null : <Pace label={t(pace)} pace={pace} />}
				</p>
			</div>
			<div
				aria-label={t("leftOf", name, words.percent(left))}
				className={styles.meter}
				data-source={account}
				role="img"
			>
				<i className={styles.fill} style={{ inlineSize: `${left * 100}%` }} />
				{time === undefined ? null : (
					<>
						<i className={styles.now} style={{ insetInlineStart: `${time * 100}%` }} />
						<span
							className={styles.reset}
							data-end={time < 0.5 ? "" : undefined}
							title={t("resetsIn", words.until(remaining))}
						>
							<span aria-hidden="true">↻</span> {words.until(remaining)}
						</span>
					</>
				)}
			</div>
		</div>
	);
}

const PACES = {
	slower: "M2 5l4.5 4.5 3-3L14 11M14 7.5V11h-3.5",
	even: "M2.5 12a6 6 0 1 1 11 0M8 9.5 10.5 6",
	faster: "M2 11l4.5-4.5 3 3L14 5M14 8.5V5h-3.5",
} as const;

function Pace({ pace, label }: { readonly pace: keyof typeof PACES; readonly label: string }) {
	return (
		<svg aria-label={label} className={styles.pace} role="img" viewBox="0 0 16 16">
			<title>{label}</title>
			<path d={PACES[pace]} />
		</svg>
	);
}

/** The time, new every half minute. */
function useNow(): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(timer);
	}, []);
	return now;
}
