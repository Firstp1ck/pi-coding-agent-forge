// What is left of the Google AI plan one of the session's model providers is signed in to. That sign-in is Pi Roam's,
// and only a session's worker is given it for a request: so the worker asks, and answers numbers alone.

import {
	arr,
	bool,
	int,
	lit,
	method,
	obj,
	oneOf,
	opt,
	Session,
	SessionId,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { USAGE_TROUBLES } from "@firstpick/pi-utils/usage-limits/types";
import { CommitModel } from "./commit-draft.ts";
import { UsageWindow } from "./contract.ts";
import { overviewPlugin } from "./plugin.ts";

/** pi-ai's id of the provider whose requests count against the plan's allowance. */
export const GOOGLE_PLAN = "google-ai-ultra";

/** Only the Overview server calls this, after checking the person and that they allowed it. */
export const PlanUsage = overviewPlugin.remote("plan-usage", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		/** Whether `provider` is such a plan, and the session may use it now. */
		held: method(obj({ provider: ProviderId }), bool()),
		read: method(
			obj({ model: CommitModel }),
			union([
				obj({ kind: lit("answered"), windows: arr(UsageWindow) }),
				obj({
					kind: lit("failed"),
					why: str(),
					code: oneOf(...USAGE_TROUBLES),
					status: opt(int()),
					retryAfter: opt(int()),
				}),
			]),
		),
	},
});
