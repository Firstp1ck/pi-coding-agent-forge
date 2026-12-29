// A citation's chip: in the composer with a pencil that opens its comment, in a sent message a button that shows the
// whole citation (`CitationLook`).

import { Chip, Composer, type ComposerChip } from "@earendil-works/elanor-react";
import { EditIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ChipProps } from "@earendil-works/pi-roam/v1/web/mentions";
import { useEffect, useRef } from "react";
import styles from "./cite.module.css";
import { citationsIn } from "./drafted.ts";
import { editorOf } from "./editors.ts";
import { QuoteIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import { type Citation, shortened } from "./own.ts";

const WORDS = 60;
const TOOLTIP = 300;

/** What the chip says: the comment, else the cited text, shortened. */
const wordsOf = ({ text, comment }: Citation): string => shortened(comment ?? text, WORDS);

export function CitationChipView({ subject, place, outcome, WithTooltip }: ChipProps<Citation>) {
	const { t } = useMessages(messages);
	const unread = outcome === "unavailable" || outcome === "failed" || outcome === "over";
	const cited = `“${shortened(subject.text, TOOLTIP)}”`;
	const tooltip = [unread ? t("notRead") : undefined, cited, subject.comment && shortened(subject.comment, TOOLTIP)];
	return (
		<WithTooltip
			render={
				<Chip.Root
					className={styles.chip}
					data-cite-chip={place}
					density="compact"
					semantic={unread ? "warning" : undefined}
					variant="soft"
				/>
			}
			tooltip={tooltip.filter((part) => part !== undefined).join("\n\n")}
		>
			<Chip.Icon>
				<QuoteIcon />
			</Chip.Icon>
			<Chip.Label>{wordsOf(subject)}</Chip.Label>
			{place === "composer" ? <Pencil citation={subject} /> : null}
		</WithTooltip>
	);
}

/** The pencil of a chip in the composer: opens its comment at the chip. */
function Pencil({ citation }: { readonly citation: Citation }) {
	const { t } = useMessages(messages);
	const actions = Composer.useActions<ComposerChip>();
	const button = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		const pencil = button.current;
		if (pencil === null) return;
		const on = new AbortController();
		// Listened to at the button itself, ahead of the prompt it stands in: there a press on a chip selects the chip and
		// moves the caret, and the press would take the focus out of the text.
		pencil.addEventListener("pointerdown", (event) => event.stopPropagation(), { signal: on.signal });
		pencil.addEventListener("mousedown", (event) => event.preventDefault(), { signal: on.signal });
		pencil.addEventListener(
			"click",
			(event) => {
				event.stopPropagation();
				const chip = pencil.closest<HTMLElement>("[data-cite-chip]");
				const prompt = pencil.closest("[contenteditable=true], [contenteditable=plaintext-only]");
				if (chip === null || prompt === null) return;
				// A chip is told only what it names, not which chip of the draft it is: the citations' chips stand in the
				// draft's order, so it is the one at its own place among them.
				const at = [...prompt.querySelectorAll("[data-cite-chip]")].indexOf(chip);
				const drafted = citationsIn(actions)[at];
				if (drafted?.subject === citation) editorOf(actions)?.({ kind: "chip", chip: drafted, at: chip, caret: caretIn(prompt) });
			},
			{ signal: on.signal },
		);
		return () => on.abort();
	}, [actions, citation]);
	return (
		<Chip.Remove aria-label={t("edit", wordsOf(citation))} data-cite-edit="" ref={button}>
			<EditIcon />
		</Chip.Remove>
	);
}

/** The text caret in `prompt`, if it stands there. */
function caretIn(prompt: Element): { readonly node: Node; readonly offset: number } | undefined {
	const selection = document.getSelection();
	const node = selection?.focusNode;
	return selection && node && prompt.contains(node) ? { node, offset: selection.focusOffset } : undefined;
}
