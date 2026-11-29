import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadProcessUtilities } from "./process-utilities.mjs";
import { RemoteWebuiController } from "./remote-core.mjs";
import { buildWebuiLaunch, startDetachedWebui } from "./webui-process.mjs";

const abort = new AbortController();
const cancel = () => abort.abort(new Error("Pi Web UI startup cancelled"));
process.once("SIGTERM", cancel);
process.once("SIGINT", cancel);
process.stdin.once("end", cancel);
process.stdin.resume();
try {
  const { detachChildProcess, terminateChildProcess } = await loadProcessUtilities();
  const options = JSON.parse(process.argv[2]);
  const root = path.resolve(path.dirname(options.webuiBin), "..");
  const { prepareWebuiStartup } = await import(pathToFileURL(path.join(root, "lib", "rpc-supervisor-client.mjs")));
  if (typeof prepareWebuiStartup !== "function") throw new Error("Web UI 0.11.6 or newer is required for safe startup cancellation");
  const { backendAgentDir } = await import(pathToFileURL(path.join(root, "lib", "agent-backend.mjs")));
  await startDetachedWebui({ ...buildWebuiLaunch(options), cwd: options.cwd, env: process.env, port: options.port,
    controller: new RemoteWebuiController({ expectedAgent: options.agent }), signal: abort.signal,
    prepareStartup: () => prepareWebuiStartup({ agentDir: backendAgentDir(options.agent), port: options.port, environment: process.env }),
    releaseChild: detachChildProcess,
    terminateChild: (child) => terminateChildProcess(child, { processGroup: true }),
  });
} catch (error) {
  console.error(String(error?.message || error).slice(-22_000));
  process.exitCode = 1;
} finally {
  process.stdin.removeListener("end", cancel);
  process.stdin.destroy();
  process.removeListener("SIGTERM", cancel);
  process.removeListener("SIGINT", cancel);
}
