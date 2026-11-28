import assert from "node:assert/strict";
import test from "node:test";
import { createFeatureRouter, FEATURE_SKILL_ROUTING_BRIDGE, FEATURE_SKILL_CONFIGURATION_ERROR, FEATURE_CLASSIFICATION_FALLBACK } from "../routing.ts";

test("routing appends one separate policy and preserves every original block byte", async () => {
  const blocks = [" base \r\n", "", "\u0000 unicode λ\n\n"];
  const router = createFeatureRouter({
    classifyRequest: async () => ({ kind: "feature_lightweight" as const, reason: "UNTRUSTED_REASON_DO_NOT_INSERT" }),
    validateFeatureSkill: () => true,
    isSubagentChild: () => false,
  });
  const result = await router.route({ prompt: "Add one command", systemPrompt: blocks }, { mode: "tui", model: {}, ui: { setStatus() {} } });
  assert.ok(result && Array.isArray(result.systemPrompt));
  assert.deepEqual(result.systemPrompt.slice(0, 3), blocks);
  assert.equal(result.systemPrompt.length, 4);
  assert.match(result.systemPrompt[3], /`lightweight` feature/);
  assert.ok(result.systemPrompt[3].endsWith(FEATURE_SKILL_ROUTING_BRIDGE));
  assert.ok(!result.systemPrompt.join("").includes("UNTRUSTED_REASON"));
  assert.deepEqual(blocks, [" base \r\n", "", "\u0000 unicode λ\n\n"]);
});

test("reset or replacement during classification cannot accept or clear a newer decision", async () => {
  let settle!: (decision: {kind: "feature_complex"; reason: string}) => void;
  const updates: unknown[] = [];
  const ctx = { mode: "rpc", model: {}, ui: { setStatus(key, value) { updates.push([key, value]); } } };
  const router = createFeatureRouter({
    classifyRequest: async (input) => input.prompt.includes("old") ? new Promise((resolve) => { settle = resolve; }) : { kind: "feature_lightweight" as const, reason: "new" },
    validateFeatureSkill: () => true, isSubagentChild: () => false,
  });
  const old = router.route({ prompt: "Add old command", systemPrompt: ["BASE"] }, ctx);
  router.reset(ctx);
  await router.route({ prompt: "Add new command", systemPrompt: ["BASE"] }, ctx);
  const accepted = [...updates];
  settle({ kind: "feature_complex", reason: "old" });
  assert.equal(await old, undefined);
  assert.deepEqual(updates, accepted);
  const continuation = await router.route({ prompt: "Continue", systemPrompt: ["BASE"] }, ctx);
  assert.match(continuation!.systemPrompt.at(-1)!, /`lightweight` feature/);
});

test("cancellation during async availability fails closed and clears prior continuation", async () => {
  let available!: (value: boolean) => void;
  let active = true;
  let calls = 0;
  const router = createFeatureRouter({
    classifyRequest: async () => ({ kind: ++calls === 1 ? "feature_complex" as const : "continuation" as const, reason: "Synthetic" }),
    validateFeatureSkill: async () => new Promise<boolean>((resolve) => { available = resolve; }),
    isSubagentChild: () => false, isActive: () => active,
  });
  const ctx = { mode: "rpc", model: {}, ui: { setStatus() {} } };
  const pending = router.route({ prompt: "Add a command", systemPrompt: ["BASE"] }, ctx);
  await Promise.resolve();
  active = false;
  available(true);
  assert.deepEqual(await pending, { systemPrompt: ["BASE", FEATURE_CLASSIFICATION_FALLBACK] });
  active = true;
  assert.equal(await router.route({ prompt: "Continue", systemPrompt: ["BASE"] }, ctx), undefined);
  assert.equal(calls, 2);
});

test("unavailable skills receive configuration policy, custom and revive starts preserve a valid decision", async () => {
  const router = createFeatureRouter({ classifyRequest: async () => ({kind: "feature_complex" as const, reason: "Synthetic"}),
    validateFeatureSkill: () => false, isSubagentChild: () => false });
  const ctx = { mode: "rpc", model: {}, ui: { setStatus() {} } };
  const result = await router.route({prompt: "Add a command", systemPrompt: ["BASE"]}, ctx);
  assert.ok(result!.systemPrompt.at(-1)!.endsWith(FEATURE_SKILL_CONFIGURATION_ERROR));
  assert.equal(await router.route({messageType: "custom", systemPrompt: ["CUSTOM"]}, ctx), undefined);
  assert.equal(await router.route({reason: "revive", prompt: "", systemPrompt: ["REVIVE"]}, ctx), undefined);
  const continuation = await router.route({prompt: "Continue", systemPrompt: ["BASE"]}, ctx);
  assert.match(continuation!.systemPrompt.at(-1)!, /`complex` feature/);
});

test("a custom start supersedes in-flight user classification without accepting its late result", async () => {
  let settle!: (value: {kind: "feature_complex"; reason: string}) => void;
  let calls = 0;
  const router = createFeatureRouter({
    classifyRequest: async () => ++calls === 1 ? new Promise((resolve) => { settle = resolve; }) : {kind: "continuation" as const, reason: "Synthetic"},
    validateFeatureSkill: () => true, isSubagentChild: () => false,
  });
  const ctx = {mode: "rpc", model: {}, ui: {setStatus() {}}};
  const pending = router.route({prompt: "Add a command", systemPrompt: ["BASE"]}, ctx);
  assert.equal(await router.route({messageType: "custom", systemPrompt: ["CUSTOM"]}, ctx), undefined);
  settle({kind: "feature_complex", reason: "Stale"});
  assert.equal(await pending, undefined);
  assert.equal(await router.route({prompt: "Continue", systemPrompt: ["BASE"]}, ctx), undefined);
  assert.equal(calls, 2);
});
