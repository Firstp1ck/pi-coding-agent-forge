import { promptRailPlugin } from "./plugin.ts";

export const messages = promptRailPlugin.messages({
	en: {
		title: "Prompt Rail",
		prompts: "Prompts in this chat",
	},
	de: {
		title: "Prompt-Leiste",
		prompts: "Prompts in diesem Chat",
	},
});
