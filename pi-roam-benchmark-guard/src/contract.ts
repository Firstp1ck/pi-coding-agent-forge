import { admin, bool, obj, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { guard } from "./plugin.ts";

// Adding this configuration at a place is the opt-in. No mutable rules or agent tools.
export const GuardKind = guard.thing("policy", {
	version: 1,
	make: { atLeast: admin },
	state: { enabled: bool() },
	methods: {},
	ticks: { read: { label: messages.message("read"), gives: ["enabled"], atLeast: viewer } },
	input: obj({}),
});
