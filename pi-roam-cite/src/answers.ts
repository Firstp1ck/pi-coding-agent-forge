// Where an answer's text is on the page and what a copy of it gives: the one file that relies on markup Pi's docs don't
// promise (README.md, "Upgrading Pi Roam"). If a marker goes, no toolbar shows, or a formula is cited as it is drawn.

/** An agent's answer in a transcript, its foot (the time, its buttons) included. */
const ANSWER = "[data-transcript-answer]";

/** The text the agent wrote in an answer. */
const TEXT = "[data-transcript-markdown]";

/** A conversation's view: its transcript and its composer. */
const VIEW = "[data-attach-drop]";

/** A formula in an answer: drawn in several copies of itself (to see, to hear), its TeX in this attribute. */
const TEX = "data-tex";

/** Text selected in one answer, as a copy of it gives it, and where it is on the page. */
export type Cited = { readonly text: string; readonly range: Range };

/** What the reader's selection holds of one answer in the view `within` stands in; none for any other selection. */
export function citedIn(within: Element | null): Cited | undefined {
	const view = within?.closest(VIEW);
	const selection = document.getSelection();
	if (!view || selection === null || selection.isCollapsed || selection.rangeCount !== 1) return undefined;
	const range = selection.getRangeAt(0).cloneRange();
	// Every conversation on the page asks: the other views' answer costs one look, before any text is read.
	if (!view.contains(range.startContainer)) return undefined;
	// A triple click ends at the start of the block after: the words selected count, not where the range's ends stand.
	const first = selectedText(range, "nextNode");
	const end = selectedText(range, "previousNode");
	const answer = first?.parentElement?.closest(`${ANSWER} ${TEXT}`);
	if (!first || !end || !answer || answer.closest(VIEW) !== view || !answer.closest(ANSWER)?.contains(end))
		return undefined;
	// Dragged on past the answer's last line: its foot's time is no words of the agent.
	const past = !answer.contains(end);
	if (past) range.setEnd(answer, answer.childNodes.length);
	const last = selectedText(range, "previousNode");
	if (last === undefined) return undefined;
	if (first !== range.startContainer) range.setStart(first, 0);
	if (last !== range.endContainer) range.setEnd(last, last.length);
	if (!isSeen(range, within)) return undefined;
	const text = copied(answer, range, selection, past).trimEnd().replace(/^(?:[^\S\n]*\n)+/, "");
	return text === "" ? undefined : { text, range };
}

/** Whether `range` shows in the view `within` stands in: not folded away, gone from the page or scrolled out of it. */
export function isSeen(range: Range, within: Element | null): boolean {
	const seen = within?.closest(VIEW)?.getBoundingClientRect();
	const at = range.getBoundingClientRect();
	// A fold may keep the boxes of what it hides.
	const shows = (node: Node) => node.isConnected && node.parentElement?.checkVisibility() === true;
	if (seen === undefined || at.width === 0 || !shows(range.startContainer) || !shows(range.endContainer)) return false;
	return at.bottom >= seen.top && at.top <= seen.bottom;
}

/**
 * What a copy of the selection in `answer` gives: Pi's own copy, asked by the event a copy key makes, which touches no
 * clipboard. It gives a mention's chip as its words and a path's as the file's full path. A formula is given once and
 * whole, as its TeX: marks around it, too small to see, say what of the copy to leave out. Where the selection reaches
 * `past` the answer it is read as `range`. The page and the reader's selection are then as they were.
 */
function copied(answer: Element, range: Range, selection: Selection, past: boolean): string {
	const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
	const formulas = [...answer.querySelectorAll<HTMLElement>(`[${TEX}]`)].filter((formula) => range.intersectsNode(formula));
	const cut = `\uE000${crypto.randomUUID().slice(0, 8)}\uE001`;
	const read = range.cloneRange();
	const inside = { start: formulas.find(holds(range.startContainer)), end: formulas.find(holds(range.endContainer)) };
	const marked = formulas.map((formula) => mark(formula, cut));
	const moves = past || formulas.length > 0;
	try {
		if (inside.start?.previousSibling) read.setStartBefore(inside.start.previousSibling);
		if (inside.end?.nextSibling) read.setEndAfter(inside.end.nextSibling);
		if (moves) {
			selection.removeAllRanges();
			selection.addRange(read);
		}
		const clipboardData = new DataTransfer();
		const copy = new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData });
		const taken = !answer.dispatchEvent(copy);
		// Taken by no handler, or by one that gave no text: the browser's own copy, which is the selection's text.
		const text = (taken && clipboardData.getData("text/plain")) || selection.toString();
		return text.split(cut).filter((_part, at) => at % 2 === 0).join("");
	} finally {
		for (const undo of marked) undo();
		if (moves && anchorNode !== null && focusNode !== null)
			selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
	}
}

const holds = (node: Node) => (element: Element) => element.contains(node);

/** Puts `formula`'s TeX before it, and `cut` at both its ends; answers how to undo it. */
function mark(formula: HTMLElement, cut: string): () => void {
	const tex = formula.getAttribute(TEX) ?? "";
	const [before, after] = [document.createElement("span"), document.createElement("span")];
	before.textContent = tex + cut;
	after.textContent = cut;
	before.style.fontSize = after.style.fontSize = "0";
	formula.before(before);
	formula.after(after);
	// Else Pi's own copy would put the TeX in once more.
	formula.removeAttribute(TEX);
	return () => {
		before.remove();
		after.remove();
		formula.setAttribute(TEX, tex);
	};
}

/** The first (`nextNode`) or last (`previousNode`) text node `range` holds more than spaces of. */
function selectedText(range: Range, step: "nextNode" | "previousNode"): Text | undefined {
	const walker = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT);
	const [edge, offset] =
		step === "nextNode" ? [range.startContainer, range.startOffset] : [range.endContainer, range.endOffset];
	// Between an element's children: from the child after the point, or the last node before it at the element's end.
	walker.currentNode = edge instanceof Text ? edge : (edge.childNodes[offset] ?? lastWithin(edge));
	for (let node: Node | null = walker.currentNode; node !== null; node = walker[step]()) {
		if (!(node instanceof Text) || !range.intersectsNode(node)) continue;
		const from = node === range.startContainer ? range.startOffset : 0;
		const to = node === range.endContainer ? range.endOffset : node.length;
		if (node.data.slice(from, to).trim() !== "") return node;
	}
	return undefined;
}

/** The last node within `node`; itself where it has none. */
function lastWithin(node: Node): Node {
	let last = node;
	while (last.lastChild !== null) last = last.lastChild;
	return last;
}
