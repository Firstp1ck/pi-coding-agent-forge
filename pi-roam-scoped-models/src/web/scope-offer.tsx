// While no favorite shows: the models Pi in the terminal is scoped to, as a start. Only an owner is offered them.

import { Button } from "@earendil-works/elanor-react";
import { useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useState } from "react";
import { messages } from "../messages.ts";
import type { ProviderTab } from "../models.ts";
import { type Favorite, TerminalScope } from "../own.ts";
import { scopedTo } from "../terminal-scope.ts";

const HOST = {};
const NO_READ = [] as const;

export function ScopeOffer({
	tabs,
	onTake,
}: {
	readonly tabs: readonly ProviderTab[];
	readonly onTake: (scope: readonly Favorite[]) => void;
}) {
	const { t } = useMessages(messages);
	const hold = useHeld(TerminalScope, HOST, NO_READ);
	const read = hold.kind === "ready" ? hold.held.plain.read : undefined;
	const [patterns, setPatterns] = useState<readonly string[]>([]);
	const { overlap } = useAction();
	useEffect(() => {
		if (read === undefined) return;
		let here = true;
		void overlap((ctx) => read({}, ctx)).then((answer) => {
			if (here && answer.kind === "done") setPatterns(answer.value);
		});
		return () => {
			here = false;
		};
	}, [read, overlap]);
	const scope = useMemo(() => scopedTo(patterns, tabs), [patterns, tabs]);
	return scope.length === 0 ? null : (
		<Button data-scoped-models-import="" density="compact" hierarchy="secondary" onClick={() => onTake(scope)}>
			{t("importScope", scope.length)}
		</Button>
	);
}
