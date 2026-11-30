type RecordValue = Record<string, unknown>;
const record = (value: unknown): value is RecordValue => value !== null && typeof value === "object" && !Array.isArray(value);

// OMP may capture tool schemas before a context handler updates its live tools.
// Filter only declaration fields, preserving messages and host-owned directives.
export function filterOmpToolPayload(payload: unknown, allowed: (name: string) => boolean): unknown {
  if (!record(payload)) return payload;
  let result = payload;
  if (Array.isArray(payload.tools)) {
    const tools = payload.tools.flatMap((tool: unknown) => {
      if (!record(tool)) return [tool];
      if (Array.isArray(tool.functionDeclarations)) {
        const declarations = tool.functionDeclarations.filter((declaration: unknown) =>
          !record(declaration) || typeof declaration.name !== "string" || allowed(declaration.name));
        return declarations.length ? [{ ...tool, functionDeclarations: declarations }] : [];
      }
      const name = record(tool.function) ? tool.function.name : tool.name;
      return typeof name === "string" && !allowed(name) ? [] : [tool];
    });
    result = { ...result, tools };
  }
  // Gemini CLI/Antigravity wraps the Google request. Other providers use tools
  // at the root. Do not recursively rewrite unrelated tool history or schemas.
  if (record(payload.request)) result = { ...result, request: filterOmpToolPayload(payload.request, allowed) };
  if (record(payload.config)) result = { ...result, config: filterOmpToolPayload(payload.config, allowed) };
  return result;
}
