// The page facet: the citation's look as a mention of its own type, never suggested at `@`, and the composer's part
// that offers it at a selection.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { mentionType } from "@earendil-works/pi-roam/v1/web/mentions";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { CitationChipView } from "./chip.tsx";
import { CitePart } from "./citing.tsx";
import { QuoteIcon } from "./icons.tsx";
import { CitationLook } from "./look.tsx";
import { messages } from "./messages.ts";
import { CitationMention } from "./own.ts";
import { citePlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	mentionType(self, CitationMention, {
		title: messages.message("citation"),
		icon: QuoteIcon,
		chip: CitationChipView,
		look: { shows: () => true, component: CitationLook },
	});
	composerPart(self, { slot: "below", part: citePlugin.id("selection"), component: CitePart });
	self.contribute(Translations, messages.translations);
});
