import assert from "node:assert/strict";
import extension, { appendWikiPolicy } from "../index.ts";

const blocks = ["STATIC\n\nbyte parity", "<skill>unchanged</skill>\n"];
assert.deepEqual(appendWikiPolicy(blocks, "POLICY"), [...blocks, "POLICY"]);
assert.deepEqual(blocks, ["STATIC\n\nbyte parity", "<skill>unchanged</skill>\n"]);
assert.equal(appendWikiPolicy("STATIC", "POLICY"), "STATIC\n\nPOLICY");

let hook: (event: any, ctx: any) => Promise<any>;
extension({ on(_name: string, handler: typeof hook) { hook = handler; }, registerTool() {}, registerCommand() {} } as any,
  { skillIsLoaded: async () => false });
const ctx = { ui: { notify() { throw new Error("unrelated prompt notified"); } }, abort() { throw new Error("unrelated prompt aborted"); } };
assert.equal(await hook!({ prompt: "Explain JSON", systemPrompt: blocks }, ctx), undefined);
assert.equal(await hook!({ messageType: "custom", get prompt() { throw new Error("custom prompt read"); } }, ctx), undefined);
assert.equal(await hook!({ reason: "revive", get prompt() { throw new Error("revived prompt read"); } }, ctx), undefined);
console.log("prompt parity and no-op tests passed");
