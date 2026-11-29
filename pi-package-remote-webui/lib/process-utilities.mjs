import { readFileSync } from "node:fs";
import { createRequire, registerHooks, stripTypeScriptTypes } from "node:module";
import { pathToFileURL } from "node:url";

// Native hosts transpile Utils, but a plain Node helper refuses TypeScript
// below node_modules. Limit Node's built-in transform to this resolved export.
export async function loadProcessUtilities() {
  const require = createRequire(import.meta.url);
  const url = pathToFileURL(require.resolve("@firstpick/pi-utils/process")).href;
  const hook = registerHooks({
    load(specifier, context, nextLoad) {
      if (specifier !== url) return nextLoad(specifier, context);
      return { format: "module", source: stripTypeScriptTypes(readFileSync(new URL(url), "utf8")), shortCircuit: true };
    },
  });
  try { return await import(url); }
  finally { hook.deregister(); }
}
