/** Loaded only by the private actual-OMP fixture; uses no SDK or network. */
import { writeFileSync } from "node:fs";
import cursorComposerOmp from "../omp.ts";

export default function nativeAdapterChecks(host: any) {
  host.on("session_start", async (_: unknown, actual: any) => {
    const results: string[] = [];
    const check = (condition: unknown, message: string) => { if (!condition) throw Error(message); results.push(message); };
    for (const event of ["session_switch", "session_branch", "session_tree", "session_clear", "session_shutdown"]) {
      const hooks = new Map<string, any[]>(); let tool: any; const commands = new Map<string, any>();
      const api = {
        on(name: string, handler: any) { hooks.set(name, [...(hooks.get(name) ?? []), handler]); },
        registerTool(value: any) { tool = value; }, registerProvider() {}, registerMessageRenderer() {},
        registerCommand(name: string, command: any) { commands.set(name, command); },
      };
      cursorComposerOmp(api);
      let answer: (value: boolean) => void = () => {};
      let dialogSignal: AbortSignal | undefined;
      const ctx = { cwd: actual.cwd, hasUI: true, ui: { confirm: (_title: string, _message: string, options: any) => {
        dialogSignal = options.signal;
        return new Promise<boolean>(resolve => { answer = resolve; });
      } } };
      const pending = tool.execute("late-confirm", { prompt: "Explicit Cursor request" }, undefined, undefined, ctx);
      for (const hook of hooks.get(event) ?? []) hook({}, ctx);
      answer(true);
      let error: unknown;
      try { await pending; } catch (caught) { error = caught; }
      check(dialogSignal?.aborted, `${event} aborts the open native confirmation`);
      check(error instanceof Error && error.name === "AbortError", `${event} rejects a stale approval before SDK creation`);
      check(tool.concurrency === "exclusive", `${event} tool remains exclusive`);
    }
    writeFileSync(process.env.CURSOR_ADAPTER_RESULT!, JSON.stringify({ ok: true, checks: results }, null, 2));
    actual.shutdown();
  });
}
