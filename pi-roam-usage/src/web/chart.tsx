// The use over time, a line per program. The lines are drawn in a box of 100 by 100 stretched to its place; everything
// with words stands around it, so nothing needs measuring. The same numbers are in the breakdown by day.

import { type PointerEvent, useState } from "react";
import { curveOf, type Sum, type Summary, ticksOf } from "./summary.ts";
import styles from "./usage.module.css";
import { NAMES, type Words } from "./words.ts";

export function Chart({
	summary,
	of,
	title,
	words,
}: {
	readonly summary: Summary;
	readonly of: "cost" | "tokens";
	readonly title: string;
	readonly words: Words;
}) {
	const [at, setAt] = useState<number>();
	const { periods, sources } = summary;
	const value = (sum: Sum) => sum[of];
	const ticks = ticksOf(Math.max(0, ...sources.flatMap(({ each }) => each.map(value))));
	const top = ticks.at(-1) || 1;
	const last = Math.max(1, periods.length - 1);
	const x = (place: number) => (place / last) * 100;
	const follow = (event: PointerEvent<HTMLDivElement>) => {
		const box = event.currentTarget.getBoundingClientRect();
		const place = Math.round(((event.clientX - box.left) / box.width) * last);
		setAt(Math.min(last, Math.max(0, place)));
	};
	const total = of === "cost" ? words.money(summary.cost) : words.tokens(summary.tokens);
	const shown = at === undefined ? undefined : periods[at];
	return (
		<section className={styles.chart}>
			<h3 className={styles.heading}>{title}</h3>
			<div aria-label={`${title}: ${total}`} className={styles.plot} data-usage-chart={of} role="img">
				{ticks.map((tick) => (
					<div className={styles.tick} key={tick} style={{ insetBlockEnd: `${(tick / top) * 100}%` }}>
						<span>{of === "cost" ? words.amount(tick) : words.tokens(tick)}</span>
					</div>
				))}
				<div
					className={styles.lines}
					onPointerDown={follow}
					onPointerLeave={() => setAt(undefined)}
					onPointerMove={follow}
				>
					<svg aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 100 100">
						{sources.toReversed().map(({ source, each }) => {
							const curve = curveOf(each.map((sum, place) => [x(place), 100 - (value(sum) / top) * 100]));
							return (
								<g data-source={source} key={source}>
									<path className={styles.area} d={`${curve}V100H0Z`} />
									<path className={styles.line} d={curve} />
								</g>
							);
						})}
					</svg>
					{at === undefined || shown === undefined ? null : (
						<>
							<div className={styles.cursor} style={{ insetInlineStart: `${x(at)}%` }} />
							<div
								className={styles.tip}
								data-usage-tip=""
								style={
									at > last / 2 ? { insetInlineEnd: `${100 - x(at)}%` } : { insetInlineStart: `${x(at)}%` }
								}
							>
								<strong>{words.span(periods, shown)}</strong>
								{sources.map(({ source, each }) => (
									<span className={styles.tipRow} key={source}>
										<i className={styles.dot} data-source={source} />
										{NAMES[source]}
										<b>{of === "cost" ? words.money(value(each[at]!)) : words.tokens(value(each[at]!))}</b>
									</span>
								))}
							</div>
						</>
					)}
				</div>
			</div>
			<div aria-hidden="true" className={styles.axis}>
				{[0, Math.floor(last / 2 + 0.5), last].map((place) =>
					periods[place] === undefined ? null : <span key={place}>{words.period(periods[place])}</span>,
				)}
			</div>
		</section>
	);
}
