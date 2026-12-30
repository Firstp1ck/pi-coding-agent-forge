// The composer's part: the open questions of its conversation, right above the message field.
//
// Pi has no slot there. The part stands in the row below the field (`slot: "below"`, mounted at every width), finds the
// field from its unseen marker, and draws through a portal into an element it puts before it, in the composer's own
// panel. So the composer grows by the questions, and the transcript above gives way as it does for a long message.
// Where the field isn't found, nothing shows here and the card in the transcript offers the form.

import type { RequestId, SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { createPortal, useRequest } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Docked, dock } from "./docked.ts";
import { useOpenQuestions } from "./open-questions.ts";

export function DockPart({ where }: ComposerButtonProps) {
	const { session, conversation } = where;
	return session === undefined || conversation === undefined ? null : (
		<Dock conversation={conversation} key={`${session}/${conversation}`} session={session} />
	);
}

function Dock({ session, conversation }: { readonly session: SessionId; readonly conversation: ConversationKey }) {
	const marker = useRef<HTMLSpanElement>(null);
	const request = useOpenQuestions(session, conversation);
	const [place, setPlace] = useState<HTMLElement>();
	useLayoutEffect(() => {
		if (request === undefined) return;
		const composer = marker.current?.closest("[data-composer-below]")?.parentElement;
		const field = composer?.querySelector("[data-composer] [data-composer-field]");
		if (field === null || field === undefined) return;
		const element = document.createElement("div");
		field.before(element);
		setPlace(element);
		return () => {
			element.remove();
			setPlace(undefined);
		};
	}, [request]);
	return (
		<>
			<span data-questionnaire-marker="" hidden ref={marker} />
			{request === undefined || place === undefined
				? null
				: createPortal(<DockedQuestions key={request} request={request} />, place)}
		</>
	);
}

function DockedQuestions({ request }: { readonly request: RequestId }) {
	const { renderForm } = useRequest(request);
	const form = renderForm();
	const shows = form !== null;
	useEffect(() => (shows ? dock(request) : undefined), [shows, request]);
	return <Docked.Provider value={true}>{form}</Docked.Provider>;
}
