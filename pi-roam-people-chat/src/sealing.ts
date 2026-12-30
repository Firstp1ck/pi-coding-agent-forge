// The chat's encryption, for the page and the server alike, on Web Crypto alone.
//
//   password + the session's salt --PBKDF2--> chat key --HKDF(nonce, session, writer)--> one key per message
//
// Only pages ever have the password or the chat key. A message's own key opens that message and no other, so handing it
// to the server is how a person lets the agent read it. The session and the writer are part of the key: a message moved
// to another session, or put under another person's name in the database, no longer opens.

import type { Box } from "./contract.ts";

/** Fixed, never read from the server: a tampered database can't ask a page for a weaker key. */
const ROUNDS = 1_000_000;
/** A message key seals one message, so its first and only initialisation vector may be zero. */
const IV = new Uint8Array(12);
const CHECK = "check";

export type Binding = { readonly session: string; readonly writer: string };

/** Browsers offer Web Crypto on HTTPS and on localhost alone. */
export const canSeal = (): boolean => globalThis.crypto?.subtle !== undefined;

export const randomText = (): string => encode(crypto.getRandomValues(new Uint8Array(16)));

export async function chatKey(password: string, salt: string): Promise<string> {
	const typed = new TextEncoder().encode(password.normalize("NFC"));
	const base = await crypto.subtle.importKey("raw", typed, "PBKDF2", false, ["deriveBits"]);
	const how = { name: "PBKDF2", hash: "SHA-256", salt: decode(salt), iterations: ROUNDS };
	return encode(new Uint8Array(await crypto.subtle.deriveBits(how, base, 256)));
}

export async function messageKey(key: string, nonce: string, { session, writer }: Binding): Promise<string> {
	const base = await crypto.subtle.importKey("raw", decode(key), "HKDF", false, ["deriveBits"]);
	const info = new TextEncoder().encode(JSON.stringify(["firstpick.people-chat", 1, session, writer]));
	const how = { name: "HKDF", hash: "SHA-256", salt: decode(nonce), info };
	return encode(new Uint8Array(await crypto.subtle.deriveBits(how, base, 256)));
}

export async function seal(key: string, text: string, binding: Binding): Promise<Box> {
	const nonce = randomText();
	const own = await aes(await messageKey(key, nonce, binding), "encrypt");
	const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv: IV }, own, new TextEncoder().encode(text));
	return { nonce, data: encode(new Uint8Array(data)) };
}

/** What `box` says, opened with its own message key; rejects for another key or a changed box. */
export async function open(key: string, { data }: Box): Promise<string> {
	const text = await crypto.subtle.decrypt({ name: "AES-GCM", iv: IV }, await aes(key, "decrypt"), decode(data));
	return new TextDecoder().decode(text);
}

/** A new chat's lock: a salt, and a box that opens only with the right password. */
export async function newLock(password: string, session: string) {
	const salt = randomText();
	const key = await chatKey(password, salt);
	return { key, lock: { salt, check: await seal(key, CHECK, { session, writer: CHECK }) } };
}

/** The chat key of `password`; `undefined` when it isn't the one `lock` was made with. */
export async function unlock(
	password: string,
	lock: { readonly salt: string; readonly check: Box },
	session: string,
): Promise<string | undefined> {
	const key = await chatKey(password, lock.salt);
	const own = await messageKey(key, lock.check.nonce, { session, writer: CHECK });
	return (await open(own, lock.check).catch(() => undefined)) === CHECK ? key : undefined;
}

function aes(key: string, use: "encrypt" | "decrypt"): Promise<CryptoKey> {
	return crypto.subtle.importKey("raw", decode(key), "AES-GCM", false, [use]);
}

function encode(bytes: Uint8Array): string {
	let text = "";
	for (const byte of bytes) text += String.fromCharCode(byte);
	return btoa(text);
}

function decode(text: string): Uint8Array<ArrayBuffer> {
	return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
}
