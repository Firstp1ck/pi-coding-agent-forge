// The looks and the people's own themes. The store checks no caller: `Mine` does. A look is one row and each theme its
// own, changed within a transaction: what another page or browser saved meanwhile stays.

import {
	arr,
	eq,
	type FacetHost,
	invalid,
	json,
	method,
	obj,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	str,
} from "@earendil-works/pi-roam/v1";
import { LookPart, LookValue, PLAIN } from "./look.ts";
import { messages } from "./messages.ts";
import { MOST_THEMES } from "./own.ts";
import { type Mode, modeOf } from "./pi-theme.ts";
import { themesPlugin } from "./plugin.ts";
import { Theme } from "./theme.ts";

const Of = obj({ person: PersonId });

export const Store = themesPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		looks: queries(LookValue, { of: Of }),
		/** The oldest first. */
		themes: queries(Theme, { of: Of }),
		change: method(obj({ person: PersonId, look: LookPart })),
		keep: method(obj({ person: PersonId, themes: arr(Theme), look: LookPart })),
		remove: method(obj({ person: PersonId, id: str() })),
		/** Everything of people removed from the Pi. */
		forget: method(obj({ persons: arr(PersonId) })),
	},
});

const Looks = themesPlugin.table("looks", {
	version: 1,
	columns: { person: PersonId, look: json(LookValue, { version: 1 }) },
	key: ["person"],
});

/** An id is a UUID v7, so themes are in the order they were made. */
const Themes = themesPlugin.table("themes", {
	version: 1,
	columns: { person: PersonId, id: str(), theme: json(Theme, { version: 1 }) },
	key: ["person", "id"],
});

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Store, (_params, self) => {
		const looks = self.table(Looks);
		const themes = self.table(Themes);
		const themesOf = (person: PersonId) =>
			query(Themes)
				.where((row) => eq(row.person, person))
				.orderBy((row) => row.id, "asc");
		return {
			looks: self.queries(
				looks,
				{ reads: ["look"], map: ({ look }) => look },
				{ of: ({ person }: { person: PersonId }) => query(Looks).where((row) => eq(row.person, person)) },
			),
			themes: self.queries(
				themes,
				{ reads: ["theme"], map: ({ theme }) => theme },
				{ of: ({ person }: { person: PersonId }) => themesOf(person) },
			),
			change: ({ person, look }, ctx) =>
				self.tx(async (tx) => {
					const now = (await tx.get(looks, { person }))?.look ?? PLAIN;
					tx.put(looks, { person, look: { ...now, ...look } });
					return null;
				}, ctx),
			keep: ({ person, themes: kept, look }, ctx) =>
				self.tx(async (tx) => {
					if (kept.some(({ mode, colors }) => modeOf(colors.canvas) !== mode))
						throw invalid("args", "themes: a theme's mode is its background's");
					const there = new Set((await tx.page(themes, themesOf(person), MOST_THEMES)).items.map(({ id }) => id));
					for (const { id } of kept) there.add(id);
					if (there.size > MOST_THEMES)
						throw invalid("args", "themes: too many", { message: messages.message("tooMany", MOST_THEMES) });
					for (const theme of kept) tx.put(themes, { person, id: theme.id, theme });
					const now = (await tx.get(looks, { person }))?.look ?? PLAIN;
					// A theme that is for the other mode now leaves the place it has here: only if it still has it.
					const has = (mode: Mode) => !kept.some((theme) => theme.id === now[mode] && theme.mode !== mode);
					const left = { ...now, light: has("light") ? now.light : null, dark: has("dark") ? now.dark : null };
					tx.put(looks, { person, look: { ...left, ...look } });
					return null;
				}, ctx),
			remove: ({ person, id }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(themes, { person, id });
					const now = (await tx.get(looks, { person }))?.look;
					if (now !== undefined && (now.light === id || now.dark === id))
						tx.put(looks, {
							person,
							look: {
								...now,
								light: now.light === id ? null : now.light,
								dark: now.dark === id ? null : now.dark,
							},
						});
					return null;
				}, ctx),
			forget: ({ persons }, ctx) =>
				self.tx(async (tx) => {
					for (const person of persons) {
						tx.delete(looks, { person });
						tx.deleteWhere(themes, (row) => eq(row.person, person));
					}
					return null;
				}, ctx),
		};
	});
}
