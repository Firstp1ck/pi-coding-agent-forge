// The addresses the Browser surface shows: programs on this device alone, as the page's CSP allows (`server.ts`).

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

/** `text` as typed ("5173", "localhost:5173/cart", a whole address) as an address on this device, else `undefined`. */
export function localUrl(text: string): string | undefined {
	const typed = text.trim().replace(/^:?(?=\d+(?:[/?#]|$))/, "localhost:");
	let url: URL;
	try {
		url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `http://${typed}`);
	} catch {
		return undefined;
	}
	const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
	return url.protocol === "http:" && local && url.username === "" && url.password === "" ? url.href : undefined;
}

/**
 * The surface's piece of the page's address: what it shows, checked again (anyone can write a link). In base64url: Pi
 * Roam's server refuses a path with an encoded slash, so a reload would fail.
 */
export const browserRoute: RouteShape<string | undefined> = {
	parse: ([piece, ...inner]) => {
		if (piece === undefined) return { value: undefined, inner };
		let address: string;
		try {
			address = atob(piece.replaceAll("-", "+").replaceAll("_", "/"));
		} catch {
			return undefined;
		}
		const value = localUrl(address);
		return value === undefined ? undefined : { value, inner };
	},
	// An address made by `URL` is ASCII, all `btoa` takes.
	format: (value) =>
		value === undefined ? [] : [btoa(value).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")],
};

export const isLoopback = (hostname: string) => ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
