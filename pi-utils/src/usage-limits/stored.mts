// Readings as one text, for a store without a schema of its own for them.

import { type KeptReading, USAGE_TROUBLES } from "./types.mts";

/** Goes up when the shape changes: a text of another version is left. */
const VERSION = 1;

export const readingsText = (readings: readonly KeptReading[]): string =>
	JSON.stringify({ version: VERSION, readings });

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const isTime = (value: unknown) => Number.isSafeInteger(value);
const isText = (value: unknown) => typeof value === "string";

const isWindow = (value: unknown) =>
	isFields(value) &&
	isText(value.id) &&
	isText(value.label) &&
	["session", "weekly", "model"].includes(value.kind as string) &&
	Number.isFinite(value.used) &&
	isTime(value.resetsAt) &&
	Number.isFinite(value.seconds);
const isGood = (value: unknown) =>
	isFields(value) &&
	isTime(value.since) &&
	isTime(value.at) &&
	Array.isArray(value.windows) &&
	value.windows.every(isWindow);
const isFailure = (value: unknown) =>
	isFields(value) &&
	isText(value.why) &&
	(value.at === undefined || isTime(value.at)) &&
	isTime(value.times) &&
	isTime(value.until) &&
	(value.code === undefined || (USAGE_TROUBLES as readonly unknown[]).includes(value.code)) &&
	(value.refused === undefined || isText(value.refused));
const isReading = (value: unknown): value is KeptReading =>
	isFields(value) &&
	isText(value.account) &&
	isTime(value.from) &&
	isTime(value.until) &&
	(value.good === undefined || isGood(value.good)) &&
	(value.failure === undefined || isFailure(value.failure));

/** What `readingsText` wrote; none for anything else, which costs one request more. */
export function readingsFrom(text: string): KeptReading[] {
	try {
		const { version, readings } = JSON.parse(text);
		return version === VERSION && Array.isArray(readings) && readings.every(isReading) ? readings : [];
	} catch {
		return [];
	}
}
