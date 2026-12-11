import { AsyncLocalStorage } from "node:async_hooks";

const ACTIVE_COMMAND_SESSION_STORAGE_KEY = Symbol.for("pi.webui.helper.activeCommandSessionStorage");
const activeCommandSessionStorage = globalThis[ACTIVE_COMMAND_SESSION_STORAGE_KEY]
  ?? (globalThis[ACTIVE_COMMAND_SESSION_STORAGE_KEY] = new AsyncLocalStorage());

// Track missing-method warnings per prototype so repeated helper registrations
// emit once per missing method without retaining ephemeral test prototypes.
const missingMethodWarningsByProto = new WeakMap();

function defaultDiagnosticWarning(diagnostic) {
  console.warn(diagnostic.message, diagnostic);
}

function emitMissingMethodDiagnostic(proto, shim, method, onDiagnostic) {
  let warned = missingMethodWarningsByProto.get(proto);
  if (!warned) {
    warned = new Set();
    missingMethodWarningsByProto.set(proto, warned);
  }
  if (warned.has(method)) return;
  warned.add(method);
  const diagnostic = {
    code: "pi-session-shim-missing-method",
    shim,
    method,
    message: `Web UI helper could not install ${shim}: AgentSession.prototype.${method} is missing or not a function.`,
  };
  const reporter = typeof onDiagnostic === "function" ? onDiagnostic : defaultDiagnosticWarning;
  reporter(diagnostic);
}

/**
 * Returns the AgentSession bound to the current async extension command execution,
 * or undefined outside a patched `_tryExecuteExtensionCommand` call.
 */
export function activeCommandSession() {
  return activeCommandSessionStorage.getStore();
}

/**
 * Patches `AgentSession.prototype._tryExecuteExtensionCommand` so overlapping
 * async extension commands observe only their own session via AsyncLocalStorage.
 */
export function installActiveCommandSessionCapture(AgentSession, { onDiagnostic } = {}) {
  const proto = AgentSession?.prototype;
  if (!proto) return false;
  if (proto.__webuiHelperCommandSessionCaptureInstalled) return true;
  const original = proto._tryExecuteExtensionCommand;
  if (typeof original !== "function") {
    emitMissingMethodDiagnostic(proto, "activeCommandSessionCapture", "_tryExecuteExtensionCommand", onDiagnostic);
    return false;
  }
  Object.defineProperty(proto, "__webuiHelperCommandSessionCaptureInstalled", { value: true });
  proto._tryExecuteExtensionCommand = function webuiHelperTryExecuteExtensionCommand(...args) {
    return activeCommandSessionStorage.run(this, () => original.apply(this, args));
  };
  return true;
}

/**
 * Patches `AgentSession.prototype.executeBash` in RPC mode so extensions handling
 * `user_bash` can supply custom bash operations or intercept results.
 */
export function installRpcUserBashSupport(AgentSession, { onDiagnostic } = {}) {
  const proto = AgentSession?.prototype;
  if (!proto) return false;
  if (proto.__webuiHelperUserBashSupportInstalled) return true;
  const original = proto.executeBash;
  if (typeof original !== "function") {
    emitMissingMethodDiagnostic(proto, "rpcUserBashSupport", "executeBash", onDiagnostic);
    return false;
  }
  Object.defineProperty(proto, "__webuiHelperUserBashSupportInstalled", { value: true });
  proto.executeBash = async function webuiHelperExecuteBash(command, onChunk, options = {}) {
    const runner = this.extensionRunner;
    const eventResult = runner?.hasHandlers?.("user_bash")
      ? await runner.emitUserBash({
        type: "user_bash",
        command,
        excludeFromContext: options?.excludeFromContext === true,
        cwd: this.sessionManager?.getCwd?.() || this._cwd || process.cwd(),
      })
      : undefined;

    if (eventResult?.result) {
      this.recordBashResult(command, eventResult.result, { excludeFromContext: options?.excludeFromContext === true });
      return eventResult.result;
    }

    const nextOptions = eventResult?.operations ? { ...options, operations: eventResult.operations } : options;
    return original.call(this, command, onChunk, nextOptions);
  };
  return true;
}
