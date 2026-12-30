import { bool, obj, participant } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { peopleChatPlugin } from "./plugin.ts";

/**
 * The agent asks to see something from the chat. The form asks for their password on the person's page; neither it nor a
 * message is in the answer. `shared`: whether the person sent messages, which come as their own message.
 */
export const AskForChat = peopleChatPlugin.request("ask", {
	version: 1,
	input: obj({}),
	answer: obj({ shared: bool() }),
	raisedBy: "agents",
	workerRaise: true,
	answeredBy: { atLeast: participant },
	title: messages.message("askTitle"),
	describe: () => "Open the people chat and choose what Pi may read",
	waiting: "Waiting for a person to open the people chat",
});
