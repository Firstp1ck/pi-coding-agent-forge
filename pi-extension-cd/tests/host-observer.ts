import { SessionManager } from "HOST_SDK";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";

const digest = file => existsSync(file) ? createHash("sha256").update(readFileSync(file)).digest("hex") : null;
const save = (name, value) => writeFileSync(`${process.env.EVIDENCE}/${name}.json`, JSON.stringify(value, null, 2));
const assistant = text => ({
  role: "assistant", content: [{ type: "text", text }], api: "openai-completions", provider: "fixture", model: "local-model",
  usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
  stopReason: "stop", timestamp: Date.now(),
});
const snapshot = async ctx => {
  const file = ctx.sessionManager.getSessionFile();
  const reopened = file && existsSync(file) ? await SessionManager.open(file) : null;
  return {
    cwd: ctx.cwd, file, header: reopened?.getHeader(), messages: reopened?.buildSessionContext().messages,
    entries: reopened?.getEntries(), leaf: reopened?.getLeafId(), artifacts: reopened?.getArtifactsDir?.(), sha256: file ? digest(file) : null,
    liveLeaf: ctx.sessionManager.getLeafId(), liveBranch: ctx.sessionManager.getBranch(),
  };
};
async function replaceSession(ctx, file, callback) {
  if (process.env.FIXTURE_HOST === "pi") return ctx.switchSession(file, { withSession: callback });
  const result = await ctx.switchSession(file);
  if (!result.cancelled) await callback(ctx);
  return result;
}
function resource(manager) {
  const directory = manager.getArtifactsDir?.();
  if (directory) {
    mkdirSync(directory, { recursive: true });
    writeFileSync(`${directory}/cd-fixture.txt`, "SESSION_RESOURCE_MARKER");
  }
}

export default function(api) {
  let veto = false;
  api.on("session_start", (_event, ctx) => ctx.ui.notify("CD_PACKAGE_FIXTURE_READY", "info"));
  api.on("session_before_switch", () => veto ? { cancel: true } : undefined);
  api.registerCommand("fixture-veto", { handler: (_args, ctx) => { veto = !veto; ctx.ui.notify(`VETO ${veto}`, "info"); } });
  api.registerCommand("fixture-state", { handler: async (args, ctx) => { save(args, await snapshot(ctx)); ctx.ui.notify(`SAVED ${args}`, "info"); } });
  api.registerCommand("fixture-branch", { handler: async (_args, ctx) => {
    const manager = await SessionManager.open(ctx.sessionManager.getSessionFile());
    const root = manager.getLeafId();
    manager.appendMessage({ role: "user", content: "ACTIVE_BRANCH_MARKER", timestamp: Date.now() });
    const active = manager.appendMessage(assistant("ACTIVE_ASSISTANT_BRANCH_MARKER"));
    manager.branch(root);
    manager.appendMessage({ role: "user", content: "DISCARDED_BRANCH_MARKER", timestamp: Date.now() });
    const abandoned = manager.appendMessage(assistant("ABANDONED_ASSISTANT_BRANCH_MARKER"));
    if (manager.flush) await manager.flush();
    resource(manager);
    save("branch-ids", { active, abandoned });
    await replaceSession(ctx, manager.getSessionFile(), async next => {
      await next.navigateTree(active, { summarize: false });
      next.ui.setEditorText("");
      save("branch", await snapshot(next));
      next.ui.notify("BRANCH_READY", "info");
    });
  } });
  api.registerCommand("fixture-root", { handler: async (_args, ctx) => {
    const manager = await SessionManager.open(ctx.sessionManager.getSessionFile());
    resource(manager);
    manager.resetLeaf();
    const rootUser = manager.appendMessage({ role: "user", content: "ROOT_NAVIGATION_USER", timestamp: Date.now() });
    manager.appendMessage(assistant("ROOT_NAVIGATION_ASSISTANT"));
    if (manager.flush) await manager.flush();
    await replaceSession(ctx, manager.getSessionFile(), async next => {
      await next.navigateTree(rootUser, { summarize: false });
      next.ui.setEditorText("");
      save("root-live", await snapshot(next));
      next.ui.notify("ROOT_READY", "info");
    });
  } });
  api.registerCommand("fixture-external", { handler: async (file, ctx) => {
    await replaceSession(ctx, file, async next => {
      save(`external-${createHash("sha256").update(file).digest("hex").slice(0, 12)}`, await snapshot(next));
      next.ui.notify("EXTERNAL_SWITCH_READY", "info");
    });
  } });
  api.registerCommand("fixture-exit", { handler: (_args, ctx) => ctx.shutdown() });
}
