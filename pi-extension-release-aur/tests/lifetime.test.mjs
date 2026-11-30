import assert from "node:assert/strict";
import test from "node:test";
import { createReleaseLifetime } from "../native-lifetime.mjs";

for (const boundary of ["clear", "tree", "switch", "branch", "shutdown", "new command"]) {
  test(`a ${boundary} boundary rejects an already pending release approval`, async () => {
    const scope = createReleaseLifetime();
    let answer;
    let publishCount = 0;
    const pending = scope.answer(scope.signal, () => new Promise(resolve => { answer = resolve; }))
      .then(value => { if (value === "Yes, commit and push to AUR") publishCount++; });
    scope.invalidate();
    answer("Yes, commit and push to AUR");
    await assert.rejects(pending, { name: "AbortError" });
    assert.equal(publishCount, 0);
    assert.equal(scope.signal.aborted, false);
    assert.equal(await scope.answer(scope.signal, async () => "No"), "No");
  });
}

test("an answer settled immediately before invalidation is still rejected", async () => {
  const scope = createReleaseLifetime();
  const pending = scope.answer(scope.signal, async () => "Yes, commit and push to AUR");
  scope.invalidate();
  await assert.rejects(pending, { name: "AbortError" });
});

test("an expired scheduled dialog callback never opens a dialog", async () => {
  const scope = createReleaseLifetime();
  const old = scope.signal;
  scope.invalidate();
  let opened = 0;
  await assert.rejects(scope.answer(old, () => { opened++; return "Yes"; }), { name: "AbortError" });
  assert.equal(opened, 0);
});
