// A project's mark on its cards: two letters of its name on a tint picked by its id, so it stays the same on every
// device and through a rename.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import styles from "./threads.module.css";

const TINTS = 8;

export function ProjectBadge({ project, name }: { readonly project: WorkspaceId; readonly name: string }) {
	return (
		<span aria-hidden="true" className={styles.badge} data-tint={tintOf(project)}>
			{monogram(name)}
		</span>
	);
}

/** The first letters of the name's first two words, or its first two letters. */
export function monogram(name: string): string {
	const words = name.split(/[^\p{L}\p{N}]+/u).filter((word) => word !== "");
	const [first = "", second] = words;
	const letters = second === undefined ? [...first].slice(0, 2) : [[...first][0], [...second][0]];
	return letters.join("").toLocaleUpperCase();
}

function tintOf(id: string): number {
	let hash = 0x811c9dc5;
	for (const char of id) hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193);
	// Ids made close together differ in few characters: spread them before the few low bits are taken.
	return ((hash ^ (hash >>> 15) ^ (hash >>> 7)) >>> 0) % TINTS;
}
