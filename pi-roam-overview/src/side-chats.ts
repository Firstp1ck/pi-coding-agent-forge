import { method, obj, Session, SessionId, str } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { overviewPlugin } from "./plugin.ts";

/**
 * Opens side chats in one session: `open` forks a conversation of it into a new one, which runs nothing until a person
 * writes there, and answers its key. The ticks are named as the agent thing's: a caller needs Send and Configure there.
 */
export const SideChats = overviewPlugin.remote("side-chats", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: {
		open: method(
			obj({ conversation: ConversationKey, name: str({ min: 1, max: 60 }) }),
			obj({ conversation: ConversationKey }),
		),
	},
	ticks: {
		send: { gives: [] },
		configure: { gives: ["open"] },
	},
});
