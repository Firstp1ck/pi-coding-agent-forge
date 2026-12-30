// The chat's encryption, for the page and the server alike, on Web Crypto alone.
//
//   a person's password + their salt --PBKDF2--> what seals their private key, which the server keeps sealed
//   a chat key, random --ECDH with each reader's public key--> one grant per reader, which only they open
//   chat key --HKDF(nonce, session, writer)--> one key per message
//
// Only pages ever have a password, a private key or a chat key. A message's own key opens that message and no other, so
// handing it to the server is how a person lets the agent read it. The session and the writer are part of the key: a
// message moved to another session, or put under another person's name in the database, no longer opens.

import type { Box, Epoch, Identity, KeyId, Reader, Sealed } from "./contract.ts";

/** Fixed, never read from the server: a tampered database can't ask a page for a weaker key. */
const ROUNDS = 1_000_000;
/** Every AES key here seals one text, so its first and only initialisation vector may be zero. */
const IV = new Uint8Array(12);
const CURVE = { name: "ECDH", namedCurve: "P-256" } as const;
const CHECK = "check";
const PREVIOUS = "previous";

export type Binding = { readonly session: string; readonly writer: string };
/** What a grant is for: it opens nowhere else. */
export type GrantBinding = {
	readonly session: string;
	readonly epoch: string;
	readonly person: string;
	readonly identity: string;
};

/** Browsers offer Web Crypto on HTTPS and on localhost alone. */
export const canSeal = (): boolean => globalThis.crypto?.subtle !== undefined;

const randomText = (bytes = 16): string => encode(crypto.getRandomValues(new Uint8Array(bytes)));

// A person's key pair

/** A public key's id: made from the key, so a page can tell that the two belong together. */
export async function identityOf(publicKey: string): Promise<KeyId> {
	const hash = await crypto.subtle.digest("SHA-256", decode(publicKey));
	return encode(new Uint8Array(hash).slice(0, 16)) as KeyId;
}

/** A new key pair for `person`, its private half sealed with `password`. */
export async function newIdentity(password: string, person: string) {
	const pair = (await crypto.subtle.generateKey(CURVE, true, ["deriveBits"])) as CryptoKeyPair;
	const publicKey = encode(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)));
	const secret = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
	const id = await identityOf(publicKey);
	const salt = randomText();
	const how = { name: "AES-GCM", iv: IV, additionalData: identityText(person, id) };
	const sealed = encode(new Uint8Array(await crypto.subtle.encrypt(how, await passwordKey(password, salt), secret)));
	const identity: Identity = { id, publicKey, salt, sealed };
	return { identity, privateKey: await importPrivate(secret) };
}

/** The private key of `identity`, which can't be read out again; `undefined` for a wrong password. */
export async function unlock(password: string, identity: Identity, person: string): Promise<CryptoKey | undefined> {
	const { id, salt, sealed } = identity;
	const how = { name: "AES-GCM", iv: IV, additionalData: identityText(person, id) };
	const key = await passwordKey(password, salt);
	const secret = await crypto.subtle.decrypt(how, key, decode(sealed)).catch(() => undefined);
	return secret && importPrivate(secret);
}

async function passwordKey(password: string, salt: string): Promise<CryptoKey> {
	const typed = new TextEncoder().encode(password.normalize("NFC"));
	const base = await crypto.subtle.importKey("raw", typed, "PBKDF2", false, ["deriveKey"]);
	const how = { name: "PBKDF2", hash: "SHA-256", salt: decode(salt), iterations: ROUNDS };
	return crypto.subtle.deriveKey(how, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

const importPrivate = (secret: ArrayBuffer) => crypto.subtle.importKey("pkcs8", secret, CURVE, false, ["deriveBits"]);

// Handing a chat key to a reader

/** `chatKey` for the owner of `publicKey` alone. */
export async function grant(chatKey: string, publicKey: string, binding: GrantBinding): Promise<Sealed> {
	const to = await crypto.subtle.importKey("raw", decode(publicKey), CURVE, false, []);
	const once = (await crypto.subtle.generateKey(CURVE, false, ["deriveBits"])) as CryptoKeyPair;
	const from = encode(new Uint8Array(await crypto.subtle.exportKey("raw", once.publicKey)));
	const own = await grantKey(once.privateKey, to, from, binding, "encrypt");
	const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv: IV }, own, decode(chatKey));
	return { from, data: encode(new Uint8Array(data)) };
}

/** The chat key in a grant; rejects for another person's, session's or chat key's grant. */
export async function openGrant(privateKey: CryptoKey, { from, data }: Sealed, binding: GrantBinding): Promise<string> {
	const sender = await crypto.subtle.importKey("raw", decode(from), CURVE, false, []);
	const own = await grantKey(privateKey, sender, from, binding, "decrypt");
	return encode(new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: IV }, own, decode(data))));
}

async function grantKey(
	mine: CryptoKey,
	theirs: CryptoKey,
	from: string,
	{ session, epoch, person, identity }: GrantBinding,
	use: "encrypt" | "decrypt",
): Promise<CryptoKey> {
	const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: theirs }, mine, 256);
	const base = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
	// `identity` is made from the reader's public key, so both public keys are in here.
	const info = new TextEncoder().encode(
		JSON.stringify(["firstpick.people-chat.grant", 1, session, epoch, person, identity, from]),
	);
	const how = { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info };
	return crypto.subtle.deriveKey(how, base, { name: "AES-GCM", length: 256 }, false, [use]);
}

// A chat's keys

/**
 * A new chat key with what the server keeps of it: a check word, and the key before it, so that whoever gets the new
 * one can read on in what was written before.
 */
export async function newEpoch(session: string, before?: string): Promise<{ key: string; epoch: Epoch }> {
	const key = randomText(32);
	const epoch = randomText() as KeyId;
	return {
		key,
		epoch: {
			epoch,
			check: await seal(key, CHECK, { session, writer: checkOf(epoch) }),
			previous: before === undefined ? null : await seal(key, before, { session, writer: PREVIOUS }),
		},
	};
}

/** Whether `key` is the one `epoch` was made with. */
export async function fits(key: string, { epoch, check }: Epoch, session: string): Promise<boolean> {
	return (await reopen(key, check, { session, writer: checkOf(epoch) })) === CHECK;
}

export type OwnGrant = { readonly epoch: KeyId; readonly identity: KeyId; readonly box: Sealed };

/**
 * The chat keys a reader has, by epoch: those granted to them, and back from each the ones before it. `epochs`: the
 * newest first. A key that doesn't fit its epoch is left out.
 */
export async function chatKeys(
	privateKey: CryptoKey,
	epochs: readonly Epoch[],
	grants: readonly OwnGrant[],
	{ session, person }: { readonly session: string; readonly person: string },
): Promise<ReadonlyMap<KeyId, string>> {
	const keys = new Map<KeyId, string>();
	let before: string | undefined;
	for (const each of epochs) {
		const given = grants.find(({ epoch }) => epoch === each.epoch);
		const tries = [
			before,
			given &&
				(await openGrant(privateKey, given.box, { ...given, session, person, identity: given.identity }).catch(
					() => undefined,
				)),
		];
		let key: string | undefined;
		for (const tried of tries) if (key === undefined && tried && (await fits(tried, each, session))) key = tried;
		before = undefined;
		if (key === undefined) continue;
		keys.set(each.epoch, key);
		if (each.previous !== null) before = await reopen(key, each.previous, { session, writer: PREVIOUS });
	}
	return keys;
}

/** `chatKey` for each of `readers` whose public key is the one their id was made from. */
export async function grantsFor(chatKey: string, epoch: KeyId, readers: readonly Reader[], session: string) {
	const made = readers.map(async ({ person, identity, publicKey }) => {
		if ((await identityOf(publicKey)) !== identity) return [];
		const box = await grant(chatKey, publicKey, { session, epoch, person, identity });
		return [{ person, identity, box }];
	});
	// One unusable public key keeps nobody else out.
	return (await Promise.all(made.map((each) => each.catch(() => [])))).flat();
}

// A message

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

/** What was sealed with `key` itself; `undefined` for anything it doesn't open, which another page may have made. */
const reopen = (key: string, box: Box, binding: Binding): Promise<string | undefined> =>
	messageKey(key, box.nonce, binding)
		.then((own) => open(own, box))
		.catch(() => undefined);

const checkOf = (epoch: string) => `${CHECK}:${epoch}`;

const identityText = (person: string, id: string) =>
	new TextEncoder().encode(JSON.stringify(["firstpick.people-chat.identity", 1, person, id]));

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
