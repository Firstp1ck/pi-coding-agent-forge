// What a subscription's limits are, and what is known of them: data alone, for a server, a page and a store.

/** Whose limits: of a program's sign-in on a machine, or `google`, a Google AI plan's allowance for other apps. */
export type UsageProvider = "claude" | "codex" | "antigravity" | "google";
/** Those a program on the machine is signed in with. */
export type MachineProvider = Exclude<UsageProvider, "google">;

/**
 * One limit: the share used (0 to 100), when its window ends and how long it is (`0`: unknown). `model`: one that is
 * told from the others by its `label` alone.
 */
export type UsageWindow = {
	readonly id: string;
	readonly label: string;
	readonly kind: "session" | "weekly" | "model";
	readonly used: number;
	readonly resetsAt: number;
	readonly seconds: number;
};

/**
 * Why there are no numbers, or no newer ones, for a host with words of its own: `none`, no sign-in; `expired`, one the
 * person has to renew; `renewing`, its program may still be at it; `refused`, by the provider.
 */
export const USAGE_TROUBLES = [
	"none",
	"no-subscription",
	"expired",
	"renewing",
	"refused",
	"unreadable",
	"failed",
	"old-version",
] as const;
export type UsageTrouble = (typeof USAGE_TROUBLES)[number];

/**
 * `ready` with `failed`: the last read failed, for this reason, and the windows are those of `at` that haven't ended
 * since. `next`: when the provider is asked again, for a failure that passes by itself. `code` says `why` or `failed`
 * without words.
 */
export type UsageAnswer =
	| { readonly kind: "unavailable"; readonly why: string; readonly code: UsageTrouble; readonly next?: number }
	| {
			readonly kind: "ready";
			readonly at: number;
			readonly windows: readonly UsageWindow[];
			readonly failed?: string;
			readonly code?: UsageTrouble;
			readonly next?: number;
	  };

/** The provider's answer, or why there is none, with its status and how long it asks to wait, if it said so. */
export type Asked =
	| { readonly kind: "answered"; readonly windows: readonly UsageWindow[] }
	| {
			readonly kind: "failed";
			readonly why: string;
			readonly code: UsageTrouble;
			readonly status?: number;
			readonly retryAfter?: number;
			/** Nobody is signed in any more: numbers of before may be another account's. */
			readonly signedOut?: boolean;
	  };

/**
 * One account's limits as a store keeps them: the last good numbers and the wait after a failure. `account` and
 * `refused` are hashes. `from` is 0 but in a row of its own without an account: when the account signed in last took
 * another's place. `until`: when none of it says anything any more. A store may leave `code` and a failure's `at` out.
 */
export type KeptReading = {
	readonly account: string;
	readonly from: number;
	readonly until: number;
	readonly good?: { readonly since: number; readonly at: number; readonly windows: readonly UsageWindow[] };
	readonly failure?: {
		readonly why: string;
		readonly code?: UsageTrouble;
		readonly at?: number;
		readonly times: number;
		readonly until: number;
		readonly refused?: string;
	};
};
