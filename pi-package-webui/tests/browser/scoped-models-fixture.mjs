export const FAKE_OWNERSHIP_SCOPED_MODELS = [
  { provider: "fake", id: "fake-model", name: "Fake Model" },
  { provider: "fake", id: "fake-model-alt", name: "Fake Alternate Model" },
];

/**
 * Builds a coherent matched `/api/scoped-models` response payload whose
 * patterns and active layer match the exact catalog models provided.
 */
export function matchedScopedModelsData(models, {
  source = "project",
  projectAvailable = true,
  revision = "fixture-scope-rev-1",
  editable = true,
  rpcRunning,
} = {}) {
  const patterns = models.map((model) => `${model.provider}/${model.id}`);
  return {
    models,
    patterns,
    source,
    scopeState: "matched",
    globalPatterns: source === "global" ? patterns : null,
    projectPatterns: source === "project" ? patterns : null,
    globalState: source === "global" ? "ok" : "missing",
    projectState: source === "project" ? "ok" : "missing",
    projectAvailable,
    revision,
    editable,
    ...(rpcRunning === undefined ? {} : { rpcRunning }),
  };
}

/**
 * Seeds `GET /api/scoped-models` with a matched model scope for browser tests
 * exercising the scoped footer listbox against a disposable profile that has no
 * saved `enabledModels`. Non-GET requests continue to the real server so
 * unexpected writes are never masked as success.
 */
export async function routeMatchedScopedModels(page, models = FAKE_OWNERSHIP_SCOPED_MODELS, options = {}) {
  await page.route((url) => url.pathname === "/api/scoped-models", (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const hasTab = Boolean(new URL(route.request().url()).searchParams.get("tab"));
    const data = matchedScopedModelsData(models, {
      ...options,
      rpcRunning: options.rpcRunning !== undefined ? options.rpcRunning : (hasTab ? true : undefined),
    });
    return route.fulfill({ json: { ok: true, data } });
  });
}
