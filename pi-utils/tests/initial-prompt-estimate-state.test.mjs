import assert from "node:assert/strict";
import {
  buildInitialPromptEstimateKey,
  resolveInitialPromptEstimateRefreshDecision,
} from "../src/initial-prompt-estimate-state.ts";
import {
  createInitialPromptEstimateService,
  estimateStableInitialPromptFromPiContext,
} from "../src/initial-prompt-estimate-service.ts";

assert.equal(
  buildInitialPromptEstimateKey({
    uncalibratedTotal: 12098,
    promptText: 8123,
    toolSchemas: 3847,
    framing: 128,
    toolCount: 18,
    calibrationMultiplier: 0.761,
    calibrationSamples: 20,
    low: 7800,
    high: 8600,
  }),
  "12098:8123:3847:128:18:0.761:20:7800:8600",
  "estimate keys should include prompt, tools, framing, calibration, and range inputs",
);

assert.equal(
  resolveInitialPromptEstimateRefreshDecision({
    requestId: 3,
    currentRequestId: 4,
    initialKey: "old-key",
    latestKey: "new-key",
  }),
  "ignore-stale-request",
  "older in-flight estimates should not publish or restart",
);

assert.equal(
  resolveInitialPromptEstimateRefreshDecision({
    requestId: 4,
    currentRequestId: 4,
    initialKey: "same-key",
    latestKey: "same-key",
  }),
  "accept-exported-estimate",
  "matching keys on the latest request should accept the export-backed estimate",
);

assert.equal(
  resolveInitialPromptEstimateRefreshDecision({
    requestId: 4,
    currentRequestId: 4,
    initialKey: "before-tools-change",
    latestKey: "after-tools-change",
  }),
  "restart-inputs-changed",
  "same request with changed prompt/tool/calibration inputs should restart estimation",
);

function makePi(toolNames = ["read"]) {
  return {
    getActiveTools: () => toolNames,
    getAllTools: () => toolNames.map((name) => ({ name, description: `${name} tool`, parameters: { type: "object" } })),
  };
}

// One-shot stable estimator retries when inputs change during estimation and settles once inputs stabilize.
{
  let promptReads = 0;
  let currentPrompt = "initial prompt";
  const ctx = {
    getSystemPrompt() {
      promptReads += 1;
      // Mutate between pre-export and post-export reads on the first attempt, then stabilize.
      if (promptReads === 3) currentPrompt = "updated prompt with more context";
      return currentPrompt;
    },
    sessionManager: { getSessionId: () => "stable-test" },
  };
  const settled = await estimateStableInitialPromptFromPiContext(makePi(), ctx, () => null, { maxAttempts: 3 });
  assert.equal(settled.settled, true, "stable estimator should settle after inputs stop changing");
  assert.equal(settled.attempts, 2, "changing inputs during attempt 1 must trigger a retry");
  assert.equal(settled.systemPrompt, "updated prompt with more context");
}

// One-shot stable estimator returns fallback with a warning if inputs never stabilize within maxAttempts.
{
  let counter = 0;
  const ctx = {
    getSystemPrompt: () => `changing prompt ${"x".repeat(++counter * 40)}`,
    sessionManager: { getSessionId: () => "unstable-test" },
  };
  const fallback = await estimateStableInitialPromptFromPiContext(makePi(), ctx, () => null, { maxAttempts: 2 });
  assert.equal(fallback.settled, false);
  assert.equal(fallback.source, "fallback");
  assert.equal(fallback.attempts, 2);
  assert.match(fallback.warning ?? "", /inputs changed while estimating/i);
}

// Service honors publishFallback=false vs true, retries on mid-flight input changes, and ignores stale requests.
{
  const publishedWithoutFallback = [];
  let promptReads = 0;
  let prompt = "stable-v1";
  const serviceNoFallback = createInitialPromptEstimateService({
    pi: makePi(),
    getCalibration: () => null,
    publishFallback: false,
    maxAttempts: 3,
    onUpdate: (snap) => publishedWithoutFallback.push(snap),
  });
  const ctx = {
    getSystemPrompt() {
      promptReads += 1;
      if (promptReads === 3) prompt = "stable-v2-changed";
      return prompt;
    },
    sessionManager: { getSessionId: () => "service-no-fallback" },
  };
  const result = await serviceNoFallback.refresh(ctx);
  assert.equal(result.status, "updated");
  assert.equal(result.snapshot.attempts, 2, "service should retry when inputs drift mid-refresh");
  assert.equal(publishedWithoutFallback.length, 1, "publishFallback=false must not emit provisional fallback snapshots");
  assert.equal(publishedWithoutFallback[0].settled, true);
  assert.equal(serviceNoFallback.getSnapshot()?.systemPrompt, "stable-v2-changed");

  const publishedWithFallback = [];
  const serviceWithFallback = createInitialPromptEstimateService({
    pi: makePi(),
    getCalibration: () => null,
    publishFallback: true,
    onUpdate: (snap) => publishedWithFallback.push(snap),
  });
  const stableCtx = {
    getSystemPrompt: () => "constant prompt",
    sessionManager: { getSessionId: () => "service-with-fallback" },
  };
  const resWithFallback = await serviceWithFallback.refresh(stableCtx);
  assert.equal(resWithFallback.status, "updated");
  assert.equal(publishedWithFallback[0].source, "fallback", "publishFallback=true should emit provisional fallback first");
  assert.equal(publishedWithFallback.at(-1).settled, true);

  // Overlapping refresh invalidates the earlier request as stale.
  const first = serviceWithFallback.refresh(stableCtx);
  const second = serviceWithFallback.refresh(stableCtx);
  const [r1, r2] = await Promise.all([first, second]);
  assert.equal(r1.status, "stale");
  assert.equal(r1.snapshot, null);
  assert.equal(r2.status, "updated");
}
