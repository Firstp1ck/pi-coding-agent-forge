// A conversation's prompts on its session's worker, as live state.

import { arr, defineFacet } from "@earendil-works/pi-roam/v1";
import { ConversationKey, conversationId } from "@earendil-works/pi-roam/v1/harness";
import { admitBySessionAccess } from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { followPrompts } from "./follow.ts";
import { Prompt, Prompts } from "./own.ts";
import { promptRailPlugin } from "./plugin.ts";

/** One follow per conversation: a remote object exists per person, and each would read the whole history. */
const Followed = promptRailPlugin.local("followed", {
	version: 1,
	params: { conversation: ConversationKey },
	members: { prompts: arr(Prompt) },
});

export default defineFacet((host) => {
	// No linger: a follow left after its last reader would keep the worker from its idle stop.
	host.serve(Followed, ({ conversation }, self) => {
		const harness = self.registry(SessionHarness);
		// A failed first read wakes again with the next harness.
		self.retryOn(harness);
		return {
			prompts: self.follow(harness, (open: OpenHarness, observer, ctx) =>
				followPrompts(open.durable, conversationId(conversation), observer, ctx),
			),
		};
	});
	host.serve(
		Prompts,
		({ conversation }, _principal, _admitted, self) => {
			const followed = self.get(Followed, { conversation });
			return { prompts: () => followed.prompts };
		},
		{ admit: admitBySessionAccess(Prompts) },
	);
});
