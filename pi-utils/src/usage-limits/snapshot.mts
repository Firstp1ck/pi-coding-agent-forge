// The limits as Claude Code last read them itself, which it keeps in `~/.claude.json`: numbers for an account there
// are none or only older ones of, without a request. The file is undocumented and holds much else, so nothing of it is
// passed on but the windows, and one of another shape counts as none.

import { claudeAnswer } from "./ask.mts";
import type { UsageMachine } from "./machine.mts";
import { claudeAccount } from "./sign-in.mts";
import type { UsageWindow } from "./types.mts";

const FILE = ".claude.json";
/** It grows with the person's projects: one this large isn't worth reading for a few numbers. */
const MOST_BYTES = 8 * 1024 * 1024;

export type Snapshot = { readonly at: number; readonly windows: readonly UsageWindow[] };

/** `changed`: the file's time, to hand back as `known`; an unchanged file isn't read again. */
export async function claudeSnapshot(
	machine: UsageMachine,
	account: string,
	known: number | undefined,
	signal: AbortSignal,
): Promise<{ readonly changed?: number; readonly snapshot?: Snapshot }> {
	const info = await machine.info(FILE, signal);
	if (info === undefined) return {};
	const { changed } = info;
	if (changed === known || info.size > MOST_BYTES) return { changed };
	const file = await machine.read(FILE, signal);
	const snapshot = file.ok ? snapshotIn(file.text, account) : undefined;
	return { changed, ...(snapshot === undefined ? {} : { snapshot }) };
}

function snapshotIn(text: string, account: string): Snapshot | undefined {
	try {
		const { cachedUsageUtilization: kept, oauthAccount: signedIn } = JSON.parse(text);
		// The numbers name the account alone, and one account has other limits in another organization.
		if (kept.accountUuid !== signedIn.accountUuid) return undefined;
		if (claudeAccount(signedIn.accountUuid, signedIn.organizationUuid) !== account) return undefined;
		const at: unknown = kept.fetchedAtMs;
		if (typeof at !== "number" || !Number.isSafeInteger(at) || at > Date.now()) return undefined;
		const windows = claudeAnswer(kept.utilization);
		return windows === undefined || windows.length === 0 ? undefined : { at, windows };
	} catch {
		// Never the error's words: a parse error quotes the file.
		return undefined;
	}
}
