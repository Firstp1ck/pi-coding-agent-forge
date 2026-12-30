// A separate Git worktree of a small repository, gone with the process: the one kind of folder whose files can go back.

import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function worktree(): string {
	const base = realpathSync(mkdtempSync(join(tmpdir(), "message-actions-page-")));
	process.once("exit", () => rmSync(base, { recursive: true, force: true }));
	const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd });
	git(base, "init", "-q", "-b", "main", "main");
	writeFileSync(join(base, "main", "a.txt"), "first\n");
	git(join(base, "main"), "add", "-A");
	git(join(base, "main"), "commit", "-qm", "first");
	git(join(base, "main"), "worktree", "add", "-q", join(base, "tree"), "-b", "work");
	return join(base, "tree");
}
