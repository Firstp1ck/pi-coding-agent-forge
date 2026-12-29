// Which composers on this page hold something unsent. Pi has no contract that tells, so this looks at the composers it
// draws: at their text only, while they are on the page, never at Pi's saved drafts, and it changes nothing in them.
//
// Bound to the markup of Pi Roam 1.10.0 (the four selectors below). Where it isn't as expected, nothing is noted and the
// sidebar has no drafts. Everything here is the page's memory: a reload starts with none, until a composer shows again.

import { checkValue, type PersonId, SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useMe } from "@earendil-works/pi-roam/v1/web";
import { createContext, useContext, useEffect, useSyncExternalStore } from "react";

/** A message's text, as an editor of the host's own composer. */
const EDITOR = "[data-composer-field] [data-message]";
/** A start composer, by the place it was opened at: also the name of its saved draft, whatever Where is picked in it. */
const START = "data-coding-start-composer";
/** A session's frame, by its session. */
const SESSION = "data-coding-session";
/** What a session's frame shows beside its main conversation: a subagent, a thing, a side view. */
const VIEW = "data-coding-view";
/** A chip in the text, what it is before its words are drawn and after they are taken out, and the words only said of it. */
const CHIP = { host: "data-chip-id", bare: "[data-chip-content]:empty", said: "[data-description], [aria-hidden]" } as const;

/** How much of a message its card may show. */
const PREVIEW = 120;

export type Unsent = {
	/** How the unsent message of each start composer begins, by its place. */
	readonly starts: ReadonlyMap<WorkspaceId, string>;
	/** The places whose start composer is on the page now. */
	readonly shown: ReadonlySet<WorkspaceId>;
	/** The sessions whose main composer holds something: that it does, not what. */
	readonly sessions: ReadonlySet<SessionId>;
};

const NONE: Unsent = { starts: new Map(), shown: new Set(), sessions: new Set() };

export class UnsentDrafts {
	#person: PersonId | undefined;
	#now = NONE;
	readonly #told = new Set<() => void>();

	readonly subscribe = (changed: () => void) => {
		this.#told.add(changed);
		return () => void this.#told.delete(changed);
	};

	/** What `person` left unsent; nothing for anyone but the one it was noted for. */
	read(person: PersonId | undefined): Unsent {
		return person !== undefined && person === this.#person ? this.#now : NONE;
	}

	/** Follows the composers on the page for `person`, until stopped: then all of it is forgotten. */
	follow(person: PersonId): () => void {
		this.#person = person;
		const editors = new Map<Element, MutationObserver>();
		const scan = () => {
			const found = new Set(document.querySelectorAll(EDITOR));
			for (const [editor, typed] of editors) {
				if (found.has(editor)) continue;
				// Its last words, where it went in the same moment they were written.
				if (typed.takeRecords().length > 0) this.#note(editor);
				typed.disconnect();
				editors.delete(editor);
			}
			for (const editor of found) {
				if (editors.has(editor)) continue;
				const typed = new MutationObserver(() => this.#note(editor));
				typed.observe(editor, { characterData: true, childList: true, subtree: true });
				editors.set(editor, typed);
				this.#note(editor);
			}
			this.#show(new Set([...found].map(ownerOf).flatMap((of) => (of?.kind === "start" ? [of.place] : []))));
		};
		// Composers coming and going. Text alone, such as an answer streaming in, is no reason to look.
		const page = new MutationObserver((changes) => {
			if (changes.some((change) => [...change.addedNodes, ...change.removedNodes].some((node) => node instanceof Element))) scan();
		});
		page.observe(document.body, { childList: true, subtree: true });
		scan();
		return () => {
			page.disconnect();
			for (const typed of editors.values()) typed.disconnect();
			this.#person = undefined;
			this.#set(NONE);
		};
	}

	/** Notes what `editor` holds now under its own composer's name, read off the editor itself and never off the address. */
	#note(editor: Element): void {
		const of = ownerOf(editor);
		if (of === undefined) return;
		// React takes the chips' words out of a composer that goes. The message still has them.
		if (!editor.isConnected && editor.querySelector(CHIP.bare) !== null) return;
		const preview = previewOf(editor);
		const { starts, sessions } = this.#now;
		if (of.kind === "start") {
			if ((starts.get(of.place) ?? "") === preview) return;
			const next = new Map(starts);
			if (preview === "") next.delete(of.place);
			else next.set(of.place, preview);
			this.#set({ ...this.#now, starts: next });
		} else if (sessions.has(of.session) !== (preview !== "")) {
			const next = new Set(sessions);
			if (preview === "") next.delete(of.session);
			else next.add(of.session);
			this.#set({ ...this.#now, sessions: next });
		}
	}

	#show(shown: ReadonlySet<WorkspaceId>): void {
		const before = this.#now.shown;
		if (shown.size !== before.size || [...shown].some((place) => !before.has(place))) this.#set({ ...this.#now, shown });
	}

	#set(now: Unsent): void {
		this.#now = now;
		for (const changed of [...this.#told]) changed();
	}
}

type Owner =
	| { readonly kind: "start"; readonly place: WorkspaceId }
	| { readonly kind: "session"; readonly session: SessionId };

/** Whose composer `editor` is; nothing for a subagent's, for one in another view and for one that names no id. */
function ownerOf(editor: Element): Owner | undefined {
	const owner = editor.closest(`[${START}], [${SESSION}], [${VIEW}]`);
	const place = owner?.getAttribute(START);
	if (place != null) return checkValue(WorkspaceId, place) === undefined ? { kind: "start", place: place as WorkspaceId } : undefined;
	const session = owner?.getAttribute(SESSION);
	if (session != null) return checkValue(SessionId, session) === undefined ? { kind: "session", session: session as SessionId } : undefined;
	return undefined;
}

/** How the message in `editor` begins, on one line: no more of a long one is read, let alone kept. */
export function previewOf(editor: Element): string {
	const words = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (node) =>
		node instanceof Element && node.closest(`[${CHIP.host}]`) !== null && node.matches(CHIP.said)
			? NodeFilter.FILTER_REJECT
			: NodeFilter.FILTER_ACCEPT,
	);
	let line = "";
	for (let node = words.nextNode(); node !== null && line.length <= PREVIEW * 2; node = words.nextNode()) {
		// A chip and a line's end stand apart from the words beside them.
		if (node instanceof Element || node.parentElement?.closest(`[${CHIP.host}]`)) line += " ";
		if (!(node instanceof Text)) continue;
		for (let at = 0; at < node.data.length && line.length <= PREVIEW * 2; at += PREVIEW)
			line = (line + node.data.slice(at, at + PREVIEW)).replace(/[\s\u200b]+/g, " ").trimStart();
	}
	const characters = [...line.trim()];
	return characters.length <= PREVIEW ? characters.join("") : `${characters.slice(0, PREVIEW).join("").trimEnd()}…`;
}

const Context = createContext(new UnsentDrafts());
export const Drafts = Context.Provider;

function usePerson(): PersonId | undefined {
	const me = useMe();
	return me?.kind === "person" ? me.person : undefined;
}

/** Follows the composers for the signed-in person, for the page's life. Renders nothing. */
export function FollowDrafts({ drafts }: { readonly drafts: UnsentDrafts }) {
	const person = usePerson();
	useEffect(() => (person === undefined ? undefined : drafts.follow(person)), [drafts, person]);
	return null;
}

/** What `pick` takes of the reader's own unsent messages: a value that is the same while it says the same. */
export function useUnsent<T>(pick: (unsent: Unsent) => T): T {
	const drafts = useContext(Context);
	const person = usePerson();
	return useSyncExternalStore(drafts.subscribe, () => pick(drafts.read(person)));
}
