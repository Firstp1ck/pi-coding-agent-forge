// The card's pieces: rows, split rows, menus, bars and small inline forms.

import { Tooltip } from "@earendil-works/elanor-react";
import { ExpandMoreIcon, Popover, usePopup } from "@earendil-works/pi-roam/v1/web";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import styles from "./overview.module.css";

export function Row({
	icon,
	children,
	trailing,
	onPress,
	label,
	muted,
	tooltip,
	tooltipSide = "bottom",
}: {
	readonly icon?: ReactNode;
	readonly children: ReactNode;
	readonly trailing?: ReactNode;
	readonly onPress?: (() => void) | undefined;
	readonly tooltip?: ReactNode;
	/** `inline-start`: past the card's edge, so the rows below stay in view. */
	readonly tooltipSide?: "bottom" | "inline-start";
	/** What the row's content doesn't say. It describes the row, whose name stays what it shows. */
	readonly label?: string;
	readonly muted?: boolean;
}) {
	const tooltipId = useId();
	const content = (
		<>
			<span className={styles.icon}>{icon}</span>
			<span className={styles.label}>{children}</span>
			{trailing}
		</>
	);
	const row =
		onPress === undefined ? (
			<div
				className={styles.row}
				data-muted={muted ? "" : undefined}
				tabIndex={tooltip ? 0 : undefined}
				title={label}
			>
				{content}
			</div>
		) : (
			<button
				className={styles.row}
				data-muted={muted ? "" : undefined}
				onClick={onPress}
				title={label}
				type="button"
			>
				{content}
			</button>
		);
	return !tooltip ? (
		row
	) : (
		<Tooltip.Root>
			<Tooltip.Trigger aria-describedby={tooltipId} delay={250} render={row} />
			<Tooltip.Portal>
				<Tooltip.Positioner
					align={tooltipSide === "bottom" ? "end" : "start"}
					className={styles.positioner}
					side={tooltipSide}
					sideOffset={tooltipSide === "bottom" ? 0 : 16}
				>
					<Tooltip.Popup className={styles.rowTooltip} id={tooltipId} role="tooltip">
						{tooltip}
					</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}

/** A button opening a menu; `children` get the menu's close. */
export function Menu({
	trigger,
	label,
	className,
	children,
}: {
	readonly trigger: ReactNode;
	readonly label: string;
	readonly className?: string | undefined;
	readonly children: (close: () => void) => ReactNode;
}) {
	const popup = usePopup();
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger aria-label={label} className={className} title={label}>
				{trigger}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="end" className={styles.positioner} side="bottom" sideOffset={4}>
					<Popover.Popup className={styles.menu} data-overview-menu="">
						{children(() => popup.onOpenChange(false))}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** A row with a main action and, past a hairline, a chevron menu. */
export function SplitRow({
	icon,
	children,
	onPress,
	menuLabel,
	menu,
	label,
	muted,
}: {
	readonly icon: ReactNode;
	readonly children: ReactNode;
	/** Left out: the whole row opens the menu. */
	readonly onPress?: (() => void) | undefined;
	readonly menuLabel: string;
	readonly menu: (close: () => void) => ReactNode;
	readonly label?: string;
	readonly muted?: boolean;
}) {
	if (onPress === undefined)
		return (
			<Menu
				className={styles.row}
				label={label ?? menuLabel}
				trigger={
					<>
						<span className={styles.icon}>{icon}</span>
						<span className={styles.label} data-muted={muted ? "" : undefined}>
							{children}
						</span>
						<ExpandMoreIcon className={styles.chevron} />
					</>
				}
			>
				{menu}
			</Menu>
		);
	return (
		<div className={styles.split}>
			<Row icon={icon} label={label ?? ""} muted={muted ?? false} onPress={onPress}>
				{children}
			</Row>
			<Menu className={styles.splitMore} label={menuLabel} trigger={<ExpandMoreIcon />}>
				{menu}
			</Menu>
		</div>
	);
}

export function MenuItem({
	children,
	onPress,
	checked,
	disabled,
	hint,
}: {
	readonly children: ReactNode;
	readonly onPress: () => void;
	readonly checked?: boolean | undefined;
	readonly disabled?: boolean;
	readonly hint?: ReactNode;
}) {
	return (
		<button aria-pressed={checked} className={styles.menuItem} disabled={disabled} onClick={onPress} type="button">
			<span className={styles.check}>{checked ? "✓" : ""}</span>
			<span className={styles.label}>{children}</span>
			{hint === undefined ? null : <span className={styles.hint}>{hint}</span>}
		</button>
	);
}

/** A one- or two-field form inside the card or a menu. */
export function InlineForm({
	fields,
	submit,
	cancel,
	onSubmit,
	onCancel,
	extra,
	pending = false,
}: {
	readonly fields: readonly {
		readonly name: string;
		readonly label: string;
		readonly value?: string;
		readonly required?: boolean;
		readonly multiline?: boolean;
	}[];
	readonly submit: string;
	readonly cancel: string;
	readonly onSubmit: (values: Record<string, string>) => void;
	readonly onCancel: () => void;
	readonly extra?: ReactNode;
	/** What was sent is still being done: until then it can't be changed, sent again or cancelled. */
	readonly pending?: boolean;
}) {
	const [values, setValues] = useState<Record<string, string>>(() =>
		Object.fromEntries(fields.map((field) => [field.name, field.value ?? ""])),
	);
	const ready = !pending && fields.every((field) => !field.required || (values[field.name] ?? "").trim() !== "");
	const send = (event?: FormEvent) => {
		event?.preventDefault();
		if (ready) onSubmit(values);
	};
	return (
		<form aria-busy={pending} className={styles.form} onSubmit={send}>
			{fields.map((field, index) => {
				const props = {
					"aria-label": field.label,
					autoFocus: index === 0,
					name: field.name,
					placeholder: field.label,
					// Not disabled, which would take the focus from who is to correct it.
					readOnly: pending,
					value: values[field.name] ?? "",
					onChange: (event: { target: { value: string } }) => {
						const { value } = event.target;
						setValues((now) => ({ ...now, [field.name]: value }));
					},
				};
				return field.multiline ? (
					<textarea
						{...props}
						key={field.name}
						onKeyDown={(event) => {
							if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) send();
						}}
						rows={3}
					/>
				) : (
					<input {...props} key={field.name} />
				);
			})}
			<div className={styles.formActions}>
				{extra}
				<button className={styles.quiet} disabled={pending} onClick={onCancel} type="button">
					{cancel}
				</button>
				<button className={styles.primary} disabled={!ready} type="submit">
					<span aria-live="polite">{submit}</span>
				</button>
			</div>
		</form>
	);
}

export type Tone = "negative" | "warning" | undefined;

/** A tinted box filled to `percent`, with a mark at `tick`: a usage window. */
export function Meter({
	label,
	value,
	percent,
	tick,
	tone,
	wide,
	title,
}: {
	readonly label: string;
	readonly value: string;
	readonly percent: number;
	readonly tick?: number | undefined;
	readonly tone: Tone;
	readonly wide: boolean;
	readonly title: string;
}) {
	return (
		<div
			aria-label={`${label}: ${value}. ${title}`}
			className={styles.meter}
			data-tone={tone}
			data-wide={wide ? "" : undefined}
			role="img"
			title={title}
		>
			<span className={styles.meterFill} style={{ inlineSize: `${percent}%` }} />
			{tick === undefined ? null : <span className={styles.meterTick} style={{ insetInlineStart: `${tick}%` }} />}
			<span className={styles.meterLabel}>{label}</span>
			<span className={styles.meterValue}>{value}</span>
		</div>
	);
}

/** A label, a hairline bar with a mark, and a value. */
export function Gauge({
	label,
	value,
	percent,
	tick,
	tone,
	title,
}: {
	readonly label: string;
	readonly value: string;
	readonly percent: number | undefined;
	readonly tick?: number;
	readonly tone?: Tone;
	readonly title?: string;
}) {
	return (
		<div aria-label={`${label}: ${value}`} className={styles.gauge} data-tone={tone} role="img" title={title}>
			<span className={styles.gaugeLabel}>{label}</span>
			<span className={styles.bar}>
				<span className={styles.barFill} style={{ inlineSize: `${percent ?? 0}%` }} />
				{tick === undefined ? null : <span className={styles.barTick} style={{ insetInlineStart: `${tick}%` }} />}
			</span>
			<span className={styles.gaugeValue}>{value}</span>
		</div>
	);
}

export function Diff({ additions, deletions }: { readonly additions: number; readonly deletions: number }) {
	const format = new Intl.NumberFormat("en-US");
	return (
		<span className={styles.diff}>
			<span data-added={additions > 0 ? "" : undefined}>+{format.format(additions)}</span>
			<span data-removed={deletions > 0 ? "" : undefined}>-{format.format(deletions)}</span>
		</span>
	);
}
