import { registerPatchApproval } from "./extensions/patch-approval.ts";

export default function patchApprovalExtension(pi: Parameters<typeof registerPatchApproval>[0]): void {
  // Compiled OMP's process.execPath launches OMP rather than a JavaScript runner.
  registerPatchApproval(pi, "node", "exclusive");
}
