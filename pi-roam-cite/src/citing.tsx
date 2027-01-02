// The composer's part of Cite, in every conversation with a composer: it watches the answers of its own view for a
// selection, and shows the toolbar and the comment there. It draws nothing in the composer itself.
//
// It stands in the row below the field (`slot: "below"`), the one place a phone keeps every part mounted; its unseen
// marker says which view it is in (`cite.module.css` keeps the row from taking room for it).

import { Composer, type ComposerChip } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { createPortal, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ComposerButtonProps, useOpenConversation } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CommentPopover } from "./comment-popover.tsx";
import { addCitation, changeComment, isFull } from "./drafted.ts";
import { type EditChip, serveEditor } from "./editors.ts";
import { messages } from "./messages.ts";
import { type Citation, isLonger, MENTIONS_READ, SideChats, TEXT_MAX } from "./own.ts";
import { linesOf, Toolbar } from "./toolbar.tsx";
import { onTouch, useCited } from "./use-cited.ts";

/** The part; nothing in a composer outside a session (a new session's), where there is no answer to cite. */
export function CitePart({ where }: ComposerButtonProps) {
	const { session, conversation } = where;
	return session === undefined || conversation === undefined ? null : (
		<Citing conversation={conversation} key={conversation} session={session} />
	);
}

/** What the comment popover is open for: a new citation of `text` selected at `range`, or a chip of the draft. */
type Commenting = { readonly kind: "new"; readonly text: string; readonly range: Range } | EditChip;

/** Citations on their way into a side chat just opened, by its session and conversation: its composer takes them. */
const forSideChat = new Map<string, Citation>();

const NO_READ = [] as const;

function Citing({ session, conversation }: { readonly session: SessionId; readonly conversation: ConversationKey }) {
	const { t } = useMessages(messages);
	const actions = Composer.useActions<ComposerChip>();
	const marker = useRef<HTMLSpanElement>(null);
	const toolbar = useRef<HTMLDivElement>(null);
	// Numbered: another comment opened, also the same chip's again, is a popover of its own.
	const [commenting, setCommenting] = useState<{ readonly on: Commenting; readonly number: number }>();
	const opened = useRef(0);
	const comment = useCallback((on: Commenting) => {
		opened.current += 1;
		setCommenting({ on, number: opened.current });
	}, []);
	const toText = useCallback(() => actions.focus({ at: "caret" }), [actions]);
	const [cited, hide, current] = useCited(marker, toolbar, toText);
	useEffect(() => serveEditor(actions, comment), [actions, comment]);

	const full = Composer.useValue(isFull);
	const here = `${session}/${conversation}`;
	useEffect(() => {
		const given = forSideChat.get(here);
		// Taken once it is in the draft: a full one gets it as soon as there is room.
		if (given === undefined || full || !addCitation(actions, given)) return;
		forSideChat.delete(here);
		toText();
	}, [actions, here, toText, full]);

	const openConversation = useOpenConversation();
	const sideChats = useHeld(SideChats, openConversation === undefined ? undefined : { session }, NO_READ);
	const can = sideChats.kind === "ready" ? sideChats.held.can : undefined;
	const opener = can?.send === undefined ? undefined : can.configure;
	const asking = useAction(opener);
	/** Why the side chat for `text` didn't open: said while that selection stands. */
	const [failed, setFailed] = useState<{ readonly text: string; readonly why: string }>();
	const ask =
		opener === undefined || openConversation === undefined || cited === undefined || isLonger(cited.text, TEXT_MAX)
			? undefined
			: async () => {
					const now = current();
					if (now === undefined || isLonger(now.text, TEXT_MAX)) return;
					const citation = { text: now.text };
					const result = await asking.run((ctx) => opener.open({ conversation, name: t("sideChat") }, ctx));
					setFailed(result.kind === "failed" ? { ...citation, why: result.error } : undefined);
					if (result.kind !== "done") return;
					forSideChat.set(`${session}/${result.value.conversation}`, citation);
					hide();
					openConversation(result.value.conversation);
				};

	/** Writes the comment on `on`, and sends the message with `send`; answers why not, nothing written or sent. */
	const save = (on: Commenting, said: string, send: boolean): string | undefined => {
		const written =
			on.kind === "new"
				? addCitation(actions, said === "" ? { text: on.text } : { text: on.text, comment: said })
				: changeComment(actions, on.chip, said);
		if (!written) return isFull(actions.getValue()) && on.kind === "new" ? t("tooMany", MENTIONS_READ) : t("notSaved");
		setCommenting(undefined);
		// The draft as it is now, by the composer's own send: at once, so nothing gets between.
		if (send) actions.submit();
		// A send on a phone puts the keyboard away, as Send does.
		if (!send || !onTouch()) backTo(on);
		return undefined;
	};
	const backTo = (on: Commenting) => {
		toText();
		// The edit replaced one chip by one chip, so the text caret's place in the page still is its place.
		const caret = on.kind === "chip" ? on.caret : undefined;
		if (caret?.node.isConnected) {
			const end = caret.node instanceof Text ? caret.node.length : caret.node.childNodes.length;
			document.getSelection()?.collapse(caret.node, Math.min(caret.offset, end));
		}
	};

	const refused =
		cited === undefined
			? undefined
			: isLonger(cited.text, TEXT_MAX)
				? t("tooLong", TEXT_MAX)
				: full
					? t("tooMany", MENTIONS_READ)
					: undefined;
	return (
		<>
			<span data-cite-marker="" hidden ref={marker} />
			{cited === undefined ? null : (
				<Toolbar
					asking={asking.pending}
					cited={cited}
					error={failed?.text === cited.text ? failed.why : undefined}
					onAsk={ask}
					onCite={() => {
						const now = current();
						if (now === undefined || isLonger(now.text, TEXT_MAX)) return;
						comment({ kind: "new", ...now });
						hide();
					}}
					ref={toolbar}
					refused={refused}
				/>
			)}
			{commenting === undefined ? null : (
				<Comment
					key={commenting.number}
					on={commenting.on}
					onDrop={(how) => {
						// Its own alone: another comment may have taken its place already.
						setCommenting((now) => (now === commenting ? undefined : now));
						// Left by going elsewhere: the focus stays there.
						if (how === "cancelled" && !onTouch()) backTo(commenting.on);
					}}
					onSave={(said, send) => save(commenting.on, said, send)}
				/>
			)}
		</>
	);
}

/** The highlight's name on the page (`cite.module.css`). */
const HIGHLIGHT = "firstpick-cite";

/** The comment popover for `on`: at the selection, which stays marked while its comment is written, or at the chip. */
function Comment({
	on,
	...ends
}: {
	readonly on: Commenting;
	readonly onSave: (comment: string, send: boolean) => string | undefined;
	readonly onDrop: (how: "cancelled" | "left") => void;
}) {
	const range = on.kind === "new" ? on.range : undefined;
	useEffect(() => {
		// The field takes the browser's own selection away.
		if (range === undefined || !("highlights" in CSS)) return;
		CSS.highlights.set(HIGHLIGHT, new Highlight(range));
		return () => {
			CSS.highlights.delete(HIGHLIGHT);
		};
	}, [range]);
	const anchor = useMemo(() => (on.kind === "chip" ? anchorAt(on.at, () => on.at.getBoundingClientRect()) : lastLineOf(on.range)), [on]);
	// Out of the composer's row: a popover leaves an element where it stands, and the row would take room for it.
	return createPortal(
		<CommentPopover
			{...ends}
			align={on.kind === "chip" ? "start" : "center"}
			anchor={anchor}
			comment={on.kind === "chip" ? (on.chip.subject.comment ?? "") : ""}
			side={on.kind === "chip" ? "top" : "bottom"}
		/>,
		document.body,
	);
}

/** The last line of `range` as an anchor. */
function lastLineOf(range: Range) {
	const { endContainer } = range;
	const element = endContainer instanceof Element ? endContainer : endContainer.parentElement;
	return anchorAt(element ?? undefined, () => linesOf(range).at(-1)!);
}

/** An anchor moving with the page, by `boxOf`; where it stood last once what it stands at is off the page. */
function anchorAt(contextElement: Element | undefined, boxOf: () => DOMRect) {
	let box = boxOf();
	return {
		contextElement,
		getBoundingClientRect: () => {
			const now = boxOf();
			if (now.width > 0) box = now;
			return box;
		},
	};
}
