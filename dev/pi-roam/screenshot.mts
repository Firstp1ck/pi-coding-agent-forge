import { hostname, userInfo } from "node:os";

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** What is used of Pi Roam's `OpenedPage`: the SDK is installed in the plugins, not here. */
type Page = {
	readonly as: { readonly name: string };
	readonly browser: {
		evaluate(expression: string): Promise<unknown>;
		call(method: string, params?: Readonly<Record<string, unknown>>): Promise<unknown>;
	};
};

/** The size of a card's picture on the Forge site. */
export const CARD = { width: 1100, height: 640, phone: false } as const;

/**
 * Saves a picture that is published: the machine's host name and the account's name on the page are replaced by made-up
 * ones first. `clip` takes a part of the page, at twice its size.
 */
export async function publicScreenshot(
	{ browser, as }: Page,
	save: (png: Buffer) => void,
	clip?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): Promise<void> {
	const names = [
		[hostname(), "workstation"],
		[as.name, "Ada"],
		[userInfo().username, "ada"],
	];
	await browser.evaluate(`(() => {
		const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		while (texts.nextNode()) for (const [real, shown] of ${JSON.stringify(names)}) {
			const node = texts.currentNode;
			if (node.nodeValue.includes(real)) node.nodeValue = node.nodeValue.replaceAll(real, shown);
		}
		// The account's initial stands alone in its mark; a key's letter (kbd) is no initial.
		for (const each of document.querySelectorAll("body *:not(kbd)"))
			if (each.children.length === 0 && each.textContent === ${JSON.stringify(as.name.slice(0, 1))}) each.textContent = "A";
	})()`);
	await pause(100);
	const { data } = (await browser.call("Page.captureScreenshot", {
		format: "png",
		...(clip === undefined ? {} : { clip: { ...clip, scale: 2 } }),
	})) as { data: string };
	save(Buffer.from(data, "base64"));
}
