import { createHash } from "node:crypto";
import { contribute, defineFacet, withTicks } from "@earendil-works/pi-roam/v1";
import { hook, ToolTask, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { GuardKind } from "./contract.ts";
import { guard } from "./plugin.ts";
import { decide } from "./policy.ts";
import { profile, review } from "./reviewer.ts";

const memoKey = guard.id("verdict");
type Result = { digest: string; verdict: "ALLOW" | "DENY" };
const refuse = (reason: string) => ({ block: `Benchmark Guard: ${reason}` });

function gate(session: string) {
	return hook(ToolTask, {
		beforeTool: async (call, api, context) => {
			const decision = decide(call.name, call.arguments);
			if (decision.kind === "deny") return refuse(decision.reason);
			try {
				const config = await profile(session);
				const current = (await api.agent(context)).model;
				if (!current || current.modelId === config.model) return refuse("A different reviewer model is required.");
				const digest = createHash("sha256").update(JSON.stringify([config, current, decision.proposal])).digest("hex");
				const prior = await api.memo<Result>(memoKey, context);
				const result = prior ?? await api.memo<Result>(memoKey, {
					digest, verdict: await review(config, decision.proposal, context.abortSignal),
				}, context);
				if (result.digest !== digest) return refuse("Request changed after review.");
				return result.verdict === "ALLOW" ? undefined : refuse("Independent reviewer denied the call.");
			} catch {
				return refuse("Reviewer unavailable, not configured for this session or returned an invalid decision. Call blocked.");
			}
		},
	});
}

export default defineFacet((host) => {
	contribute(host, guard.id("gate"), (self) => {
		const session = self.registry(WorkerRuntime).value.session;
		thingHarness(self, GuardKind, (things) => {
			const active = things.some(held => withTicks(held.ref, "read") !== undefined);
			return active ? { hooks: [gate(session)] } : {};
		});
	});
});
