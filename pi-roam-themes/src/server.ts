// The server facet: serves each person their look and own themes, and has every page start with the look its browser
// last had.

import { allow, constant, contribute, defineFacet, deny } from "@earendil-works/pi-roam/v1";
import { PageHeadScripts, PersonsRemoved } from "@earendil-works/pi-roam/v1/server";
import { LOOK_HEAD_SCRIPT } from "./head.ts";
import { PLAIN } from "./look.ts";
import { Mine, MOST_THEMES } from "./own.ts";
import { themesPlugin } from "./plugin.ts";
import { Store, serveStore } from "./store.ts";

export default defineFacet((host, facet) => {
	facet.contribute(PageHeadScripts, { source: LOOK_HEAD_SCRIPT, when: "always" });
	serveStore(host);
	contribute(host, themesPlugin.id("persons-removed"), (self) => {
		const store = self.get(Store, {});
		self.contribute(
			PersonsRemoved,
			async (persons, ctx) => void (await store.forget({ persons: [...persons] }, ctx)),
		);
	});
	host.serve(
		Mine,
		(_params, _principal, { person }, self) => {
			const store = self.get(Store, {});
			const looks = self.liveQuery(store.looks.of, { person }, { first: 1 });
			const themes = self.liveQuery(store.themes.of, { person }, { first: MOST_THEMES });
			return {
				look: self.derive([looks], ([{ rows }]) => rows[0] ?? PLAIN),
				own: self.derive([themes], ([{ rows }]) => [...rows]),
				change: (look, ctx) => store.change({ person, look }, ctx),
				keep: ({ themes: kept, look }, ctx) => store.keep({ person, themes: kept, look }, ctx),
				remove: ({ id }, ctx) => store.remove({ person, id }, ctx),
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({ person: principal.person }) : NOT_PERSON),
		},
	);
});

const NOT_PERSON = deny("themes: only a person has a look");
