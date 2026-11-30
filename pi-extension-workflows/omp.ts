/**
 * OMP entry point. The workflow runtime, commands and storage are the same as the Pi entry; only the
 * task runner differs, because each task runs as a separate OMP process in ACP mode instead of
 * `pi --mode json`.
 */
import workflowExtension from "./index.ts";
import { createSubprocessTaskRunner } from "./src/task-runner.ts";

export default function workflowOmpExtension(omp: Parameters<typeof workflowExtension>[0]) {
  return workflowExtension(omp, { taskRunner: createSubprocessTaskRunner({ host: "omp" }) });
}
