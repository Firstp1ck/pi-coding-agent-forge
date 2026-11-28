import { SessionManager, type ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { registerCd } from "./core.ts";

export default function cdHistoryExtension(omp: ExtensionAPI) {
  // The shared commands use only the common command, lifecycle and UI methods.
  // Session creation stays host-specific, including OMP's asynchronous fork.
  registerCd(omp as unknown as Parameters<typeof registerCd>[0], async (source, cwd) => {
    if (!source) return SessionManager.createEmptySessionFile(cwd);
    const session = await SessionManager.forkFrom(source, cwd);
    const file = session.getSessionFile();
    if (!file) throw new Error("Unable to persist the conversation fork");
    return file;
  });
}
