/**
 * What the agent reads of shared messages: the sharer's note, then each message quoted under its writer's name. Every
 * line of a message is quoted, so its text can't pass for the sharer's own words.
 */
export function sharedText(picked: readonly { readonly name: string; readonly text: string }[], note: string): string {
	const quoted = picked.map(({ name, text }) =>
		[`**${name.replace(/\s+/g, " ")}:**`, ...text.split(/\r\n|[\n\r\u2028\u2029]/)]
			.map((line) => `> ${line}`.trimEnd())
			.join("\n"),
	);
	return [note.trim(), "From the chat between the people in this session:", ...quoted]
		.filter((part) => part !== "")
		.join("\n\n");
}
