// The card on the start screen, before the first message makes the session. Pi Roam has no part to add there, and keeps
// what is picked to itself. Two of its components that draw nothing are given it, for the command menu: Change location…
// (the place, the folder and how to pick another) and Set current model as default (the model). Both are replaced by
// themselves with the card beside them.

import type { FacetHost, PiRoamPrincipal, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { useHostedView } from "@earendil-works/pi-roam/v1/web/kit";
import { LocationCommand, MakeDefaultCommand } from "@earendil-works/pi-roam/v1/web/sessions";
import { useLayoutEffect, useSyncExternalStore } from "react";
import { contributeAround } from "./around.ts";
import { StartCard } from "./card.tsx";
import { Overlay } from "./floating.tsx";

/** The model shown by the message box of each place on the page. */
const models = new Map<WorkspaceId, ModelChoice>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};

function useReportModel(workspace: WorkspaceId, model: ModelChoice | undefined): void {
	useLayoutEffect(() => {
		if (model === undefined) return;
		models.set(workspace, model);
		for (const listener of listeners) listener();
		return () => {
			if (models.get(workspace) === model) models.delete(workspace);
		};
	}, [workspace, model]);
}

export function contributeStart(host: FacetHost<PiRoamPrincipal>): void {
	contributeAround(host, "start-model", MakeDefaultCommand, (BuiltIn) => (props) => {
		useReportModel(props.workspace, props.value ?? undefined);
		return <BuiltIn {...props} />;
	});
	contributeAround(host, "start-location", LocationCommand, (BuiltIn) => (props) => (
		<>
			<BuiltIn {...props} />
			{props.kind === "start" ? (
				<StartOverlay onChange={props.onChange} value={props.value} workspace={props.workspace} />
			) : null}
		</>
	));
}

function StartOverlay(props: Omit<Parameters<typeof StartCard>[0], "model">) {
	const model = useSyncExternalStore(subscribe, () => models.get(props.workspace));
	// A project's page: the coding app shows it as a part of its own.
	const hosted = useHostedView();
	return (
		<Overlay corner={hosted} place={startOf}>
			<StartCard {...props} model={model} />
		</Overlay>
	);
}

/** The card's width and the room around it (`.float`), in rem. */
const CARD = 21;

/** The start screen or a project's page, wide where the card fits beside the message box. */
function startOf(marker: Element) {
	const over = marker.closest<HTMLElement>("[data-coding-start], [data-coding-project]");
	const composer = marker.closest("[data-coding-start-composer]");
	if (over === null || composer === null) return undefined;
	const beside = (over.clientWidth - composer.clientWidth) / 2;
	const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
	return { over, wide: beside >= CARD * rem };
}
