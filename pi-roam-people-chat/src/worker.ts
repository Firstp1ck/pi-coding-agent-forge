// The agent's one tool: it asks a person for messages, and is given neither the chat nor a password.

import { agentTool, defineFacet, described, obj, SessionRequestReceipt, str } from "@earendil-works/pi-roam/v1";
import { defineExtension, raiseAsAgents } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { peopleChatPlugin } from "./plugin.ts";
import { AskForChat } from "./request.ts";

const ask = defineTool({
	name: agentTool(peopleChatPlugin.name, "ask"),
	// Messages go to the main conversation, so only its agent asks.
	scope: "main",
	description:
		"Asks the people of this session to open their encrypted people chat and choose messages for you. A form in this " +
		"conversation and their Inbox opens it on their own page, with their own password (they can start it there if there " +
		"is none yet); you never get either. Returns `{ request, status }` at once: end your turn then. Chosen messages come as that " +
		"person's own message, quoted, perhaps after the request's notice. A `resolved` notice doesn't say whether they " +
		"sent any: they may only have started the chat.",
	parameters: obj({
		why: described(str({ min: 1, max: 1000 }), "What you need from the chat, so a person can decide what to choose."),
	}),
	structuredOutputSchema: SessionRequestReceipt,
	execute: async ({ why }, _api, context) => answered(await raiseAsAgents(AskForChat, { input: {}, why }, context)),
});

export default defineFacet((_host, self) => {
	self.contribute(HarnessPlugins, [
		defineExtension({
			name: peopleChatPlugin.id("agent"),
			namespace: {
				name: ask.name.slice(0, ask.name.lastIndexOf("__")),
				description:
					"The encrypted chat the people of this session have among themselves: ask them to open it and send you messages from it.",
				instructions:
					"Ask only when a person wants you to read the chat or to set it up. Never ask for anyone's password in a message " +
					"or a question, and never look for the chat in Pi Roam's files.",
			},
			tools: [ask],
		}),
	]);
});
