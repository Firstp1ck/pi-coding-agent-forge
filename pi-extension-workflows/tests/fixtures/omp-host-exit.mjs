// Host stand-in that exits while its OMP task is still being cancelled, as on host shutdown.
import { fileURLToPath } from "node:url";
import { createSubprocessTaskRunner } from "../../src/task-runner.ts";

const fixture = fileURLToPath(new URL("./fake-omp-acp.mjs", import.meta.url));
const runner = createSubprocessTaskRunner({ host: "omp", terminationGraceMs: 500, invocation: { command: process.execPath, argsPrefix: [fixture] } });
process.env.FAKE_OMP_SCENARIO = JSON.stringify({ turns: [{ hang: 8000 }] });
const controller = new AbortController();
void runner.runTask({ id: "t", name: "T", prompt: "go" }, {
  cwd: process.cwd(), input: {}, run: { runId: "host-exit" }, phase: { id: "p", name: "P", mode: "sequential", tasks: [] }, priorOutputs: "",
  signal: controller.signal,
  onSubprocessEvent: (event) => {
    if (event.type !== "stderr") return;
    const dir = /SESSION_DIR=(\S+)/.exec(event.line)?.[1];
    if (!dir) return;
    process.stdout.write(`${dir}\n`);
    controller.abort();
    process.exit(0);
  },
});
