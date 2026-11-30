import { SessionManager, type ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { registerCd } from "./core.ts";

export default function cdHistoryExtension(omp: ExtensionAPI) {
  // The shared commands use only the common command, lifecycle and UI methods.
  // Session creation stays host-specific, including OMP's asynchronous fork.
  const syncSession = registerCd(omp as unknown as Parameters<typeof registerCd>[0], async (source, cwd, activeLeafId) => {
    if (!source) return SessionManager.createEmptySessionFile(cwd);
    const session = await SessionManager.forkFrom(source, cwd);
    // A live /tree selection may precede the physical journal tail. A blank
    // native branch summary makes that selection durable without model text.
    if (session.getLeafId() !== activeLeafId) {
      session.branchWithSummary(activeLeafId, "", undefined, true);
      await session.flush();
    }
    const file = session.getSessionFile();
    if (!file) throw new Error("Unable to persist the conversation fork");
    return file;
  });
  omp.on("session_switch", (_event, ctx) => syncSession(ctx.cwd, ctx.ui));
}
