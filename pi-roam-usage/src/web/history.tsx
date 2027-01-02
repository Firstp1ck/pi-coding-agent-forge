// Cost and Tokens: what was used in the range, per program, over time, by type, and per model or day.

import { EmptyState, IconButton, Popover, SegmentedControl, Table } from "@earendil-works/elanor-react";
import { InfoIcon } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import type { Range } from "../own.ts";
import { Chart } from "./chart.tsx";
import { Mark } from "./mark.tsx";
import type { Sum, Summary, Type } from "./summary.ts";
import styles from "./usage.module.css";
import { NAMES, type Words } from "./words.ts";

type Of = "cost" | "tokens";

export function HistoryView({
	summary,
	of,
	range,
	words,
}: {
	readonly summary: Summary;
	readonly of: Of;
	readonly range: Range;
	readonly words: Words;
}) {
	const { t, tokens, money } = words;
	if (summary.tokens === 0 && summary.cost === 0)
		return (
			<EmptyState.Root>
				<EmptyState.Body>
					<EmptyState.Copy>
						<EmptyState.Title level={3}>{t("nothing")}</EmptyState.Title>
						<p>{t("nothingHint")}</p>
					</EmptyState.Copy>
				</EmptyState.Body>
			</EmptyState.Root>
		);
	const hours = range === "24h";
	const title = t(of === "cost" ? (hours ? "hourlyCost" : "dailyCost") : hours ? "hourlyTokens" : "dailyTokens");
	return (
		<>
			<div className={styles.top}>
				<section className={styles.sum}>
					<p className={styles.big} data-usage-total={of}>
						{of === "cost" ? money(summary.cost) : tokens(summary.tokens)}
					</p>
					<p className={styles.under}>
						{t("sessions", summary.sessions, words.count(summary.sessions))}
						{of === "cost" ? <Estimate words={words} /> : null}
					</p>
					<ul className={styles.sources}>
						{summary.sources.map((each) => (
							<li data-usage-source={each.source} key={each.source}>
								<i className={styles.dot} data-source={each.source} />
								<Mark source={each.source} />
								<span className={styles.source}>
									<b>{NAMES[each.source]}</b> {t("sessions", each.sessions, words.count(each.sessions))}
								</span>
								<b className={styles.amount}>{of === "cost" ? money(each.cost) : tokens(each.tokens)}</b>
								<span className={styles.share}>
									{of === "cost"
										? t("ofCost", words.share(part(each, summary, of)), tokens(each.tokens))
										: t("ofTokens", words.share(part(each, summary, of)), money(each.cost))}
								</span>
							</li>
						))}
					</ul>
				</section>
				<Chart of={of} summary={summary} title={title} words={words} />
			</div>
			<section>
				<h3 className={styles.heading}>{t("totals")}</h3>
				<dl className={styles.totals}>
					<Total name={t("processed")}>{tokens(summary.tokens)}</Total>
					<Total name={t("cachedInput")}>{tokens(summary.cached)}</Total>
					<Total name={t("uncachedInput")}>{tokens(summary.uncached)}</Total>
					<Total name={t("output")}>{tokens(summary.output)}</Total>
					<Total name={t("savings")}>
						{summary.unsaved === 0
							? money(summary.saved)
							: summary.saved > 0
								? t("partial", money(summary.saved))
								: t("unavailable")}
					</Total>
				</dl>
			</section>
			<Types of={of} summary={summary} words={words} />
			<Breakdown hours={hours} of={of} summary={summary} words={words} />
		</>
	);
}

const part = (sum: Sum, whole: Sum, of: Of) => (whole[of] > 0 ? sum[of] / whole[of] : 0);

function Total({ name, children }: { readonly name: string; readonly children: ReactNode }) {
	return (
		<div>
			<dt>{name}</dt>
			<dd>{children}</dd>
		</div>
	);
}

function Estimate({ words: { t } }: { readonly words: Words }) {
	return (
		<>
			{` · ${t("apiEstimate")}`}
			<Popover.Root>
				<Popover.Trigger
					delay={150}
					openOnHover
					render={
						<IconButton
							aria-label={`${t("apiEstimate")}: ${t("estimateMeans")}`}
							className={styles.info}
							density="compact"
							hierarchy="tertiary"
						/>
					}
				>
					<InfoIcon />
				</Popover.Trigger>
				<Popover.Portal>
					<Popover.Positioner className={styles.over} side="bottom">
						<Popover.Popup aria-label={t("apiEstimate")} className={styles.means}>
							{t("estimateMeans")}
						</Popover.Popup>
					</Popover.Positioner>
				</Popover.Portal>
			</Popover.Root>
		</>
	);
}

/** What the tokens were, or what of them cost, as shares of one bar. */
function Types({ summary, of, words }: { readonly summary: Summary; readonly of: Of; readonly words: Words }) {
	const { t } = words;
	const names: Record<Type, string> = {
		input: t("input"),
		cacheRead: t("cacheRead"),
		cacheWrite: t("cacheWrite"),
		thinking: t("thinking"),
		output: t(of === "cost" ? "output" : "otherOutput"),
		other: t("other"),
	};
	const types = (of === "cost" ? summary.costTypes : summary.tokenTypes).filter(([, amount]) => amount > 0);
	return (
		<section>
			<h3 className={styles.heading}>{t(of === "cost" ? "costByType" : "tokensByType")}</h3>
			<div aria-hidden="true" className={styles.types}>
				{types.map(([type, amount]) => (
					<i data-type={type} key={type} style={{ flexGrow: amount / (summary[of] || 1) }} />
				))}
			</div>
			<ul className={styles.legend}>
				{types.map(([type, amount]) => (
					<li key={type}>
						<i data-type={type} />
						{names[type]} <b>{of === "cost" ? words.money(amount) : words.tokens(amount)}</b>
					</li>
				))}
			</ul>
		</section>
	);
}

function Breakdown({
	summary,
	of,
	hours,
	words,
}: {
	readonly summary: Summary;
	readonly of: Of;
	readonly hours: boolean;
	readonly words: Words;
}) {
	const { t } = words;
	const [by, setBy] = useState<"model" | "day">("model");
	const day = t(hours ? "hour" : "day");
	const models = summary.models.toSorted((a, b) => b[of] - a[of]);
	return (
		<section>
			<div className={styles.headed}>
				<h3 className={styles.heading}>{t("breakdown")}</h3>
				<SegmentedControl.Root
					aria-label={t("by")}
					density="compact"
					onValueChange={([value]) => {
						if (value !== undefined) setBy(value);
					}}
					value={[by]}
				>
					<SegmentedControl.Item value="model">{t("model")}</SegmentedControl.Item>
					<SegmentedControl.Item value="day">{day}</SegmentedControl.Item>
				</SegmentedControl.Root>
			</div>
			<Table.Container>
				<Table.Root className={styles.table} data-usage-by={by}>
					<Table.Head>
						<Table.Row>
							{by === "model" ? <Table.HeaderCell measure="nowrap">#</Table.HeaderCell> : null}
							<Table.HeaderCell className={styles.wide}>{by === "model" ? t("model") : day}</Table.HeaderCell>
							<Table.HeaderCell align="end">{t("cost")}</Table.HeaderCell>
							<Table.HeaderCell align="end">{t("share")}</Table.HeaderCell>
							<Table.HeaderCell align="end">{t("tokens")}</Table.HeaderCell>
						</Table.Row>
					</Table.Head>
					<Table.Body>
						{by === "model"
							? models.map((each, place) => (
									<Table.Row key={`${each.source} ${each.model}`}>
										<Table.Cell className={styles.quiet} measure="nowrap">
											{place + 1}
										</Table.Cell>
										<Table.Cell className={styles.wide}>
											<span className={styles.model} title={NAMES[each.source]}>
												<Mark source={each.source} />
												{each.model}
											</span>
											<i
												className={styles.bar}
												data-source={each.source}
												style={{ inlineSize: `calc(${part(each, models[0] ?? each, of)} * var(--bar))` }}
											/>
										</Table.Cell>
										<Amounts of={of} sum={each} whole={summary} words={words} />
									</Table.Row>
								))
							: summary.days.map((each) => (
									<Table.Row key={each.period}>
										<Table.Cell className={styles.wide}>
											{words.span(summary.periods, each.period)}
										</Table.Cell>
										<Amounts of={of} sum={each} whole={summary} words={words} />
									</Table.Row>
								))}
					</Table.Body>
				</Table.Root>
			</Table.Container>
		</section>
	);
}

function Amounts({
	sum,
	whole,
	of,
	words,
}: {
	readonly sum: Sum;
	readonly whole: Sum;
	readonly of: Of;
	readonly words: Words;
}) {
	return (
		<>
			<Table.Cell align="end" measure="nowrap">
				{sum.unpriced > 0 && sum.cost === 0 ? words.t("noPrice") : words.money(sum.cost)}
			</Table.Cell>
			<Table.Cell align="end" className={styles.quiet} measure="nowrap">
				{words.share(part(sum, whole, of))}
			</Table.Cell>
			<Table.Cell align="end" className={styles.quiet} measure="nowrap">
				{words.tokens(sum.tokens)}
			</Table.Cell>
		</>
	);
}
