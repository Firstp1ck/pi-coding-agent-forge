// The questions, one at a time: above the message field, and in the sheet the transcript's card and the Inbox open. In
// the card itself: where to answer while they are open, the reader's own answers after.
//
// What is picked and typed is kept per request for the page's life, so another session's visit, a hidden panel or the
// sheet lose nothing. Nothing is sent before Send answers.

import { Button, Checkbox, Chip, IconButton, Input, Radio } from "@earendil-works/elanor-react";
import type { MessagesOf, RequestId, Static, Translator } from "@earendil-works/pi-roam/v1";
import { type Command, ExpandLessIcon, ExpandMoreIcon, type RequestFormProps, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, type MouseEvent, use, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { QuestionsRequest } from "./contract.ts";
import { Docked, useIsDocked } from "./docked.ts";
import { PICK_OPTION, PickKey } from "./keys.ts";
import { messages } from "./messages.ts";
import styles from "./questionnaire.module.css";
import {
	allowsOther,
	answersOf,
	bounds,
	type Draft,
	draftOf,
	type Option,
	type Problem,
	pick,
	problemOf,
	type Question,
	wordsOf,
	write,
} from "./questions.ts";

type Props = RequestFormProps<Static<typeof QuestionsRequest.input>, Static<typeof QuestionsRequest.answer>>;

type Work = { readonly at: number; readonly hidden: boolean; readonly drafts: Readonly<Record<string, Draft>> };

/** How soon a second tap is the same double-tap, in ms: a touch browser may report its taps as two single clicks. */
const DOUBLE_TAP = 400;

/** What is picked and typed so far, by request. */
const works = new Map<RequestId, Work>();

export function QuestionsForm(props: Props) {
	return props.compact ? <Card {...props} /> : <Panel {...props} />;
}

/** The card's own part in the transcript. */
function Card({ request, input: { questions }, status, mine, canAnswer, pending, openSheet }: Props) {
	const { t } = useMessages(messages);
	const docked = useIsDocked(request);
	if (status === "open") {
		if (docked) return <p className={styles.note}>{t("answerBelow")}</p>;
		return canAnswer ? (
			<div className={styles.buttons}>
				<Button data-questionnaire-open="" disabled={pending} onClick={openSheet}>
					{t("answerHere")}
				</Button>
			</div>
		) : null;
	}
	return mine ? <Answered answers={mine.answers} questions={questions} /> : null;
}

/** Each question with the reader's answer. */
function Answered({
	questions,
	answers,
}: {
	readonly questions: readonly Question[];
	readonly answers: Static<typeof QuestionsRequest.answer>["answers"];
}) {
	const { t } = useMessages(messages);
	return (
		<dl className={styles.answers} data-questionnaire-answers="">
			{questions.map((question, index) => {
				const words = wordsOf(question, answers[index]!);
				return (
					<div key={question.id}>
						<dt>{question.prompt}</dt>
						<dd>{words.length === 0 ? t("noChoice") : words.join(", ")}</dd>
					</div>
				);
			})}
		</dl>
	);
}

function Panel(form: Props) {
	const { request, input, status, mine, canAnswer, refreshing, pending, failed, answer, decline } = form;
	const { questions } = input;
	const { t } = useMessages(messages);
	const docked = use(Docked);
	const ids = useId();
	const root = useRef<HTMLElement>(null);
	const [work, setWork] = useState<Work>(() => works.get(request) ?? { at: 0, hidden: false, drafts: {} });
	const change = (to: Partial<Work>) =>
		setWork((now) => {
			const next = { ...now, ...to };
			works.set(request, next);
			return next;
		});
	const { at, drafts } = work;
	// Only the panel above the field can be hidden, and has the button to show it again.
	const hidden = docked && work.hidden;
	const question = questions[at] ?? questions[0]!;
	const draft = draftOf(drafts, question.id);
	const problem = problemOf(question, draft);
	// Said once the person tried to go on, or picked too many; not over an untouched question.
	const [tried, setTried] = useState<string>();
	// A press while the request is read again (another one changed): sent once it may be.
	const [wanted, setWanted] = useState(false);
	// What tells a click on Next that belongs to the one before it from a press of its own.
	// `between`: a key was pressed, or something picked or typed, since that one.
	const presses = useRef({ touch: false, tapped: -Infinity, between: false });
	const went = useRef(false);
	const last = at === questions.length - 1;

	const put = (to: Draft) => {
		presses.current.between = true;
		setTried(undefined);
		change({ drafts: { ...drafts, [question.id]: to } });
	};
	const go = (to: number) => {
		setTried(undefined);
		change({ at: to });
		went.current = true;
	};
	// The pressed button may be gone or mean another thing now: the new question takes the focus. Its prompt at once: a
	// sheet that finds the focus gone with the old question takes it for itself. Its option a frame later: options learn
	// their place in the group only after they are drawn, and the arrows would start from no option or a wrong one.
	useLayoutEffect(() => {
		void at;
		if (!went.current) return;
		went.current = false;
		promptOf(root.current)?.focus({ preventScroll: true });
		requestAnimationFrame(() => focusFirst(root.current));
	}, [at]);
	const on = () => {
		if (pending || wanted) return;
		if (problem !== undefined) setTried(question.id);
		else if (last) setWanted(true);
		else go(at + 1);
	};
	const click = ({ detail, timeStamp }: MouseEvent) => {
		const { touch, tapped, between } = presses.current;
		const tap = touch && detail > 0;
		// A double-click is one press: its second click would answer the question its first has just brought up.
		const second = !between && (detail > 1 || (tap && timeStamp - tapped < DOUBLE_TAP));
		if (second) return;
		presses.current = { touch, tapped: tap ? timeStamp : -Infinity, between: detail === 0 };
		on();
	};
	useEffect(() => {
		if (!wanted || refreshing) return;
		setWanted(false);
		if (canAnswer) void answer({ answers: answersOf(questions, drafts) });
	}, [wanted, refreshing, canAnswer, answer, questions, drafts]);

	const over = status !== "open";
	useEffect(() => {
		if (over) works.delete(request);
	}, [over, request]);

	if (!canAnswer && !refreshing && !pending)
		return status === "resolved" && mine ? <Answered answers={mine.answers} questions={questions} /> : null;

	const { max } = bounds(question);
	const saying = problem !== undefined && (tried === question.id || problem.kind !== "few") ? problem : undefined;
	const promptId = `${ids}-prompt`;
	const hintId = `${ids}-hint`;
	const named = {
		"aria-labelledby": promptId,
		"aria-describedby": saying === undefined && question.type === "single" ? undefined : hintId,
	};
	const rows = question.options.map((option, index) => (
		<OptionRow
			checked={draft.selected.includes(option.id)}
			command={docked ? PICK_OPTION[index] : undefined}
			key={option.id}
			multi={question.type === "multi"}
			onKey={() => {
				put(pick(question, draft, option.id));
				// Then Enter goes on.
				control(root.current, option.id)?.focus();
			}}
			onToggle={() => put(pick(question, draft, option.id))}
			option={option}
		/>
	));
	return (
		<section
			aria-label={t("panel")}
			className={docked ? styles.docked : styles.panel}
			data-questionnaire={docked ? "docked" : "sheet"}
			onKeyDown={(event) => {
				// A held key is one press: its repeats would answer the questions that come after this one.
				const held = event.key === "Enter" && event.repeat && !event.nativeEvent.isComposing;
				if (!held && !goesOn(event)) return;
				event.preventDefault();
				if (held) return;
				presses.current.between = true;
				on();
			}}
			ref={root}
		>
			<header className={styles.head}>
				<span className={styles.label}>{question.label ?? t("requestTitle")}</span>
				<span aria-label={t("progressSpoken", at + 1, questions.length)} className={styles.progress} role="img">
					{t("progress", at + 1, questions.length)}
				</span>
				{docked ? (
					<IconButton
						aria-expanded={!hidden}
						aria-label={t(hidden ? "expand" : "collapse")}
						data-questionnaire-hide=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => change({ hidden: !hidden })}
					>
						{hidden ? <ExpandLessIcon /> : <ExpandMoreIcon />}
					</IconButton>
				) : null}
			</header>
			<p
				aria-live="polite"
				className={hidden ? styles.promptHidden : styles.prompt}
				data-questionnaire-prompt=""
				id={promptId}
				tabIndex={-1}
			>
				{question.prompt}
			</p>
			{hidden ? null : (
				<>
					<div className={styles.options} key={question.id}>
						{question.type === "single" ? (
							<Radio.Group
								{...named}
								className={styles.group}
								onValueChange={(id) => put(pick(question, draft, id as string))}
								value={draft.selected[0] ?? ""}
							>
								{rows}
							</Radio.Group>
						) : (
							<div {...named} className={styles.group} role="group">
								{rows}
							</div>
						)}
						{allowsOther(question) ? (
							<Input
								aria-label={t("other")}
								className={styles.other}
								data-questionnaire-other=""
								onValueChange={(words) => put(write(question, draft, words))}
								placeholder={t("other")}
								value={draft.other}
							/>
						) : null}
					</div>
					<p
						className={saying === undefined && !failed ? styles.note : styles.problem}
						id={hintId}
						role={saying === undefined && !failed ? undefined : "alert"}
					>
						{saying !== undefined
							? wordsOfProblem(question, saying, t)
							: failed
								? t("failed")
								: question.type === "single"
									? null
									: question.maxSelections === undefined
										? t("severalAllowed")
										: t("upTo", max)}
					</p>
					<div className={styles.buttons}>
						<Button
							className={styles.dismiss}
							data-questionnaire-dismiss=""
							disabled={!canAnswer || pending || wanted}
							focusableWhenDisabled
							hierarchy="tertiary"
							onClick={() => void decline()}
						>
							{t("dismiss")}
						</Button>
						{at === 0 ? null : (
							<Button data-questionnaire-back="" hierarchy="secondary" onClick={() => go(at - 1)}>
								{t("back")}
							</Button>
						)}
						<Button
							data-questionnaire-next=""
							onClick={click}
							onPointerDown={({ pointerType }) => {
								presses.current.touch = pointerType === "touch";
							}}
							pending={pending || wanted}
						>
							{t(last ? "send" : "next")}
						</Button>
					</div>
				</>
			)}
		</section>
	);
}

function OptionRow({
	option,
	multi,
	checked,
	command,
	onKey,
	onToggle,
}: {
	readonly option: Option;
	readonly multi: boolean;
	readonly checked: boolean;
	/** What picks it from the keyboard, wherever the focus is in the conversation. */
	readonly command: Command | undefined;
	readonly onKey: () => void;
	readonly onToggle: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		// biome-ignore lint/a11y/noLabelWithoutControl: the Radio or Checkbox inside is the control.
		<label className={styles.option} data-questionnaire-option={option.id}>
			{multi ? (
				<Checkbox.Root checked={checked} data-control={option.id} onCheckedChange={onToggle}>
					<Checkbox.Indicator />
				</Checkbox.Root>
			) : (
				<Radio.Root data-control={option.id} value={option.id}>
					<Radio.Indicator />
				</Radio.Root>
			)}
			<span className={styles.words}>
				<span className={styles.name}>
					{option.label}
					{option.recommended ? (
						<Chip.Root density="compact" variant="soft">
							<Chip.Label>{t("recommended")}</Chip.Label>
						</Chip.Root>
					) : null}
				</span>
				{option.description ? <span className={styles.description}>{option.description}</span> : null}
			</span>
			{command === undefined ? null : <PickKey className={styles.keys} command={command} onPress={onKey} />}
		</label>
	);
}

/** Enter on an option or in one's own answer; a button's Enter is its press, an input method's its own. */
function goesOn({ key, target, nativeEvent, altKey, ctrlKey, metaKey, shiftKey }: KeyboardEvent): boolean {
	if (key !== "Enter" || altKey || ctrlKey || metaKey || shiftKey || nativeEvent.isComposing) return false;
	return target instanceof HTMLElement && target.closest("[data-questionnaire-option], [data-questionnaire-other]") !== null;
}

const control = (root: HTMLElement | null, option: string) =>
	[...(root?.querySelectorAll<HTMLElement>("[data-control]") ?? [])].find((each) => each.dataset.control === option);

const promptOf = (root: HTMLElement | null) => root?.querySelector<HTMLElement>("[data-questionnaire-prompt]");

/**
 * Shows the question from its start and focuses its picked option, else its first. Where a long prompt leaves that one
 * out of view, the prompt takes the focus: Tab leads from it to the options.
 */
function focusFirst(root: HTMLElement | null): void {
	const all = [...(root?.querySelectorAll<HTMLElement>("[data-control]") ?? [])];
	const option = all.find((each) => each.hasAttribute("data-checked")) ?? all[0];
	// To the option first, which may be far down its list, then back to the start of a prompt longer than the screen.
	option?.scrollIntoView({ block: "nearest" });
	root?.querySelector("header")?.scrollIntoView({ block: "nearest" });
	(option !== undefined && isInView(option) ? option : promptOf(root))?.focus({ preventScroll: true });
}

/** Whether the middle of `control` shows, cut off by no scroller around it. */
function isInView(control: HTMLElement): boolean {
	const { x, y, width, height } = control.getBoundingClientRect();
	const shown = document.elementFromPoint(x + width / 2, y + height / 2);
	return control.closest("[data-questionnaire-option]")?.contains(shown) ?? false;
}

function wordsOfProblem(
	question: Question,
	{ kind, bound }: Problem,
	t: Translator<(typeof messages)["namespace"], MessagesOf<typeof messages>>,
): string {
	if (kind === "long") return t("tooLong", bound);
	if (kind === "many") return t("pickAtMost", bound);
	if (question.type === "multi") return t("pickAtLeast", bound);
	return t(allowsOther(question) ? "pickOne" : "pickOption");
}
