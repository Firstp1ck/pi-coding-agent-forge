// A local refusal is final. There is deliberately no local "allow" decision.
export type Decision = { kind: "deny"; reason: string } | { kind: "review"; proposal: string };
const deny = (reason: string): Decision => ({ kind: "deny", reason });
const widgets = new Set(["make", "read", "edit", "write", "errors", "frames", "state", "change_state"]
	.map((verb) => `pi__html_widgets__widget__${verb}`));

// A conservative syntax check, not a realpath check. Use an empty folder without links.
function localFile(path: unknown): boolean {
	if (typeof path !== "string" || path.length > 4096) return false;
	const parts = path.replace(/^\.\//, "").split("/");
	return parts.every((part) => /^[a-zA-Z0-9_-][a-zA-Z0-9_. -]*$/.test(part) && !/[. ]$/.test(part));
}

export function decide(name: string, args: Record<string, unknown>): Decision {
	if (name === "bash") {
		const cmd = args.command;
		if (typeof cmd !== "string" || !cmd.trim() || cmd.length > 20_000) return deny("Missing or oversized command.");
		if (/[^\t\n\x20-\x7e\u00a0-\u{10ffff}]|[\p{Cf}\p{Zl}\p{Zp}]/u.test(cmd)) return deny("Unsafe display characters.");
		if (Object.keys(args).some(k => k !== "command" && k !== "timeout")) return deny("Unexpected Bash arguments.");
		if (/\b(?:sudo|pkexec|doas|systemctl|crontab|mkfs|shutdown|reboot)\b/.test(cmd)) return deny("System administration is out of scope.");
	} else if (name === "read" || name === "write" || name === "edit") {
		if (!localFile(args.path)) return deny("Use a simple relative file path without hidden or parent directories.");
	} else if (name === "codemode" || name === "pi__things__workspace__open") {
		// Code Mode dispatches nested calls through this hook too.
	} else if (!widgets.has(name) || args.workspace !== undefined) {
		return deny("Tool unavailable in a guarded benchmark.");
	}
	const proposal = JSON.stringify({ tool: name, arguments: args });
	if (Buffer.byteLength(proposal) > 65536) return deny("Use a smaller call. Review is limited to 64 KiB.");
	if (/-----BEGIN [^\n]{0,40}PRIVATE KEY-----|\bBearer\s+\S{8,}|\b(?:sk-|ghp_|github_pat_)[a-z0-9_-]{16,}|\b(?:api[_-]?key|password|token)\s*[:=]\s*\S{6,}/i.test(proposal)) {
		return deny("Possible credential in tool arguments. Not sent for review.");
	}
	return {kind: "review", proposal};
}
