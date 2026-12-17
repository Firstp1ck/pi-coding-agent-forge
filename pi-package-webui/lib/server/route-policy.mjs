/**
 * Canonical HTTP API route policy registry for Pi Web UI.
 *
 * Single source of truth for guarded route metadata (localhost-only rules,
 * tab/draft scope, and OMP backend support). `lib/trust-boundaries.mjs`
 * re-exports `LOCALHOST_ONLY_POST_ROUTES` from this module so there are never
 * two competing registries.
 */

export const OMP_UNSUPPORTED_MESSAGE =
  "This operation manages Pi installations or credentials. Manage OMP with its native CLI.";

const VALID_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
const VALID_TAB_MODES = new Set(["required", "draft-ok", "none"]);
const VALID_GROUPS = new Set(["files", "tabs", "updates", "system-network"]);

function policy({
  method,
  path,
  patternLabel = typeof path === "string" ? path : String(path),
  group,
  localhostOnly = false,
  localhostMessage = null,
  tab = "none",
  ompUnsupported = false,
  ompMessage = ompUnsupported ? OMP_UNSUPPORTED_MESSAGE : null,
  requiresStartupProbe = false,
}) {
  if (!VALID_METHODS.has(method)) throw new Error(`Invalid route policy method: ${method}`);
  if (typeof path !== "string" && !(path instanceof RegExp)) throw new Error(`Invalid route policy path for ${method}`);
  if (!VALID_GROUPS.has(group)) throw new Error(`Invalid route policy group: ${group}`);
  if (!VALID_TAB_MODES.has(tab)) throw new Error(`Invalid route policy tab mode: ${tab}`);
  if (localhostOnly && (!localhostMessage || typeof localhostMessage !== "string")) {
    throw new Error(`Localhost-only route policy ${method} ${patternLabel} must declare a localhostMessage`);
  }
  if (ompUnsupported && (!ompMessage || typeof ompMessage !== "string")) {
    throw new Error(`OMP-unsupported route policy ${method} ${patternLabel} must declare an ompMessage`);
  }
  return Object.freeze({
    method,
    path,
    patternLabel,
    group,
    localhostOnly: Boolean(localhostOnly),
    localhostMessage: localhostOnly ? localhostMessage : null,
    tab,
    ompUnsupported: Boolean(ompUnsupported),
    ompMessage: ompUnsupported ? ompMessage : null,
    requiresStartupProbe: Boolean(requiresStartupProbe),
  });
}

/**
 * Declarative policy table covering files, tabs, updates, and system/network routes.
 * Preserves exact pre-existing HTTP status codes and error messages.
 */
export const ROUTE_POLICIES = Object.freeze([
  // --- Files ---
  policy({ method: "GET", path: "/api/files", group: "files", tab: "draft-ok" }),
  policy({
    method: "DELETE",
    path: "/api/files",
    group: "files",
    tab: "required",
    localhostOnly: true,
    localhostMessage: "Deleting files from the Web UI is only allowed from localhost",
  }),
  policy({
    method: "POST",
    path: "/api/files/create",
    group: "files",
    tab: "required",
    localhostOnly: true,
    localhostMessage: "Creating files from the Web UI is only allowed from localhost",
  }),
  policy({
    method: "POST",
    path: "/api/files/move",
    group: "files",
    tab: "required",
    localhostOnly: true,
    localhostMessage: "Moving files from the Web UI is only allowed from localhost",
  }),
  policy({
    method: "GET", path: "/api/files/workspace-editors", group: "files",
    localhostOnly: true, localhostMessage: "Editor discovery is only allowed from localhost",
  }),
  policy({
    method: "POST", path: "/api/files/open-workspace", group: "files", tab: "draft-ok",
    localhostOnly: true, localhostMessage: "Opening a workspace is only allowed from localhost",
  }),
  policy({ method: "GET", path: "/api/files/search", group: "files", tab: "draft-ok" }),
  policy({ method: "GET", path: "/api/files/content", group: "files", tab: "draft-ok" }),
  policy({
    method: "POST",
    path: "/api/files/content",
    group: "files",
    tab: "required",
    localhostOnly: true,
    localhostMessage: "Saving files from the Web UI is only allowed from localhost",
  }),
  policy({
    method: "POST",
    path: "/api/files/open-default",
    group: "files",
    tab: "required",
    localhostOnly: true,
    localhostMessage: "Opening files in the default editor is only allowed from localhost",
  }),
  policy({ method: "GET", path: "/api/skill-file", group: "files", tab: "required" }),
  policy({
    method: "POST",
    path: "/api/skill-file",
    group: "files",
    tab: "required",
    localhostOnly: true,
    localhostMessage: "Saving skill files is only allowed from localhost",
  }),
  policy({ method: "GET", path: "/api/aur-review/report-content", group: "files", tab: "required" }),
  policy({ method: "GET", path: "/api/directories", group: "files", tab: "none" }),
  policy({ method: "POST", path: "/api/directories", group: "files", tab: "draft-ok" }),
  policy({ method: "GET", path: "/api/path-suggestions", group: "files", tab: "draft-ok" }),
  policy({ method: "GET", path: "/api/path-fast-picks", group: "files", tab: "none" }),
  policy({ method: "POST", path: "/api/path-fast-picks", group: "files", tab: "draft-ok" }),
  policy({ method: "POST", path: "/api/attachments", group: "files", tab: "required" }),
  policy({
    method: "GET",
    path: "/api/append-system-files",
    group: "files",
    tab: "required",
    localhostOnly: true,
    localhostMessage: "APPEND_SYSTEM.md discovery is only allowed from localhost",
  }),
  policy({
    method: "POST",
    path: "/api/append-system-selection",
    group: "files",
    tab: "required",
    localhostOnly: true,
    localhostMessage: "Saving an APPEND_SYSTEM.md selection is only allowed from localhost",
  }),

  // --- Tabs & Workspaces ---
  policy({ method: "GET", path: "/api/tabs", group: "tabs", tab: "none" }),
  policy({ method: "POST", path: "/api/tabs", group: "tabs", tab: "none" }),
  policy({ method: "GET", path: "/api/session-organization", group: "tabs", tab: "none", ompUnsupported: true }),
  policy({ method: "PUT", path: "/api/session-organization", group: "tabs", tab: "none", ompUnsupported: true }),
  policy({ method: "GET", path: "/api/tabs/history", group: "tabs", tab: "none" }),
  policy({ method: "POST", path: "/api/tabs/history", group: "tabs", tab: "none" }),
  policy({ method: "POST", path: "/api/tabs/close", group: "tabs", tab: "none" }),
  // Saved-conversation actions target a session by tabId or sessionPath in the
  // body, independent of the active tab, and work with zero open tabs.
  policy({
    method: "POST",
    path: "/api/tabs/history/delete",
    group: "tabs",
    tab: "none",
    localhostOnly: true,
    localhostMessage: "Deleting saved sessions is only allowed from localhost",
  }),
  policy({
    method: "POST",
    path: "/api/tabs/history/rename",
    group: "tabs",
    tab: "none",
    localhostOnly: true,
    localhostMessage: "Renaming sessions is only allowed from localhost",
  }),
  policy({
    method: "POST",
    path: "/api/tabs/history/suggest-title",
    group: "tabs",
    tab: "none",
    localhostOnly: true,
    localhostMessage: "Suggesting session titles is only allowed from localhost",
  }),
  policy({ method: "POST", path: "/api/tabs/reopen", group: "tabs", tab: "none" }),
  policy({
    method: "GET",
    path: /^\/api\/tabs\/([^/]+)\/sampling-parameters$/,
    patternLabel: "/api/tabs/:id/sampling-parameters",
    group: "tabs",
    tab: "required",
  }),
  policy({
    method: "PUT",
    path: /^\/api\/tabs\/([^/]+)\/sampling-parameters$/,
    patternLabel: "/api/tabs/:id/sampling-parameters",
    group: "tabs",
    tab: "required",
  }),
  policy({
    method: "PATCH",
    path: /^\/api\/tabs\/.+$/,
    patternLabel: "/api/tabs/:id",
    group: "tabs",
    tab: "required",
  }),
  policy({
    method: "DELETE",
    path: /^\/api\/tabs\/.+$/,
    patternLabel: "/api/tabs/:id",
    group: "tabs",
    tab: "required",
  }),
  policy({ method: "GET", path: "/api/events", group: "tabs", tab: "required" }),
  policy({ method: "GET", path: "/api/workspaces", group: "tabs", tab: "none" }),
  policy({ method: "POST", path: "/api/workspaces", group: "tabs", tab: "none" }),
  policy({
    method: "POST",
    path: /^\/api\/workspaces\/([^/]+)\/load$/,
    patternLabel: "/api/workspaces/:id/load",
    group: "tabs",
    tab: "none",
  }),
  policy({
    method: "DELETE",
    path: /^\/api\/workspaces\/([^/]+)$/,
    patternLabel: "/api/workspaces/:id",
    group: "tabs",
    tab: "none",
  }),
  policy({
    method: "POST",
    path: "/api/session-delete",
    group: "tabs",
    tab: "required",
    localhostOnly: true,
    localhostMessage: "Deleting sessions is only allowed from localhost",
  }),

  // --- Updates & Optional Features ---
  policy({ method: "GET", path: "/api/update-status", group: "updates", tab: "none", ompUnsupported: true }),
  policy({
    method: "GET",
    path: "/api/update/startup-probe",
    group: "updates",
    tab: "none",
    localhostOnly: true,
    localhostMessage: "Startup probes are only allowed from localhost",
    ompUnsupported: true,
    requiresStartupProbe: true,
  }),
  policy({
    method: "POST",
    path: "/api/update/plan",
    group: "updates",
    tab: "none",
    localhostOnly: true,
    localhostMessage: "Creating update plans is only allowed from localhost",
    ompUnsupported: true,
  }),
  policy({
    method: "POST",
    path: "/api/update/apply",
    group: "updates",
    tab: "none",
    localhostOnly: true,
    localhostMessage: "Applying updates is only allowed from localhost",
    ompUnsupported: true,
  }),
  policy({
    method: "GET",
    path: /^\/api\/update\/transactions\/([A-Za-z0-9._-]{1,128})$/,
    patternLabel: "/api/update/transactions/:id",
    group: "updates",
    tab: "none",
    localhostOnly: true,
    localhostMessage: "Viewing update transactions is only allowed from localhost",
    ompUnsupported: true,
  }),
  policy({
    method: "POST",
    path: "/api/update/rollback",
    group: "updates",
    tab: "none",
    localhostOnly: true,
    localhostMessage: "Rolling back updates is only allowed from localhost",
    ompUnsupported: true,
  }),
  policy({
    method: "POST",
    path: "/api/update",
    group: "updates",
    tab: "none",
    localhostOnly: true,
    localhostMessage: "Updating Pi from the Web UI is only allowed from localhost",
    ompUnsupported: true,
  }),
  policy({
    method: "POST",
    path: "/api/component-update",
    group: "updates",
    tab: "none",
    localhostOnly: true,
    localhostMessage: "Component updates are only allowed from localhost",
    ompUnsupported: true,
  }),
  policy({ method: "GET", path: "/api/optional-features", group: "updates", tab: "none", ompUnsupported: true }),
  policy({
    method: "POST",
    path: "/api/optional-feature-install",
    group: "updates",
    tab: "required",
    localhostOnly: true,
    localhostMessage: "Installing optional Web UI features is only allowed from localhost",
    ompUnsupported: true,
  }),
  policy({
    method: "POST",
    path: "/api/optional-feature-install-batch",
    group: "updates",
    tab: "required",
    localhostOnly: true,
    localhostMessage: "Installing optional Web UI features is only allowed from localhost",
    ompUnsupported: true,
  }),
  policy({
    method: "POST",
    path: "/api/optional-feature-migration/recheck",
    group: "updates",
    tab: "none",
    localhostOnly: true,
    localhostMessage: "Rechecking optional feature migration is only allowed from localhost",
    ompUnsupported: true,
  }),
  policy({
    method: "POST",
    path: "/api/optional-feature-migration/dismiss",
    group: "updates",
    tab: "none",
    localhostOnly: true,
    localhostMessage: "Dismissing optional feature migration is only allowed from localhost",
    ompUnsupported: true,
  }),

  // --- System, Network, Auth & Policy ---
  policy({ method: "GET", path: "/api/health", group: "system-network", tab: "none" }),
  policy({ method: "GET", path: "/api/webui-status", group: "system-network", tab: "none" }),
  policy({ method: "GET", path: "/api/pi-release-notes", group: "system-network", tab: "none" }),
  policy({ method: "GET", path: "/api/native-parity", group: "system-network", tab: "none" }),
  policy({ method: "GET", path: "/api/network", group: "system-network", tab: "none" }),
  policy({
    method: "GET",
    path: "/api/network/qr",
    group: "system-network",
    tab: "none",
    localhostOnly: true,
    localhostMessage: "Remote QR generation is only allowed from localhost",
  }),
  policy({
    method: "POST",
    path: "/api/network/open",
    group: "system-network",
    tab: "none",
    localhostOnly: true,
    localhostMessage: "Opening to the network is only allowed from localhost",
  }),
  policy({
    method: "POST",
    path: "/api/network/close",
    group: "system-network",
    tab: "none",
    localhostOnly: true,
    localhostMessage: "Closing network access is only allowed from localhost",
  }),
  policy({
    method: "POST",
    path: "/api/remote-auth/settings",
    group: "system-network",
    tab: "none",
    localhostOnly: true,
    localhostMessage: "Remote PIN authentication settings are only allowed from localhost",
  }),
  policy({
    method: "POST",
    path: "/api/restart",
    group: "system-network",
    tab: "none",
    localhostOnly: true,
    localhostMessage: "Restart is only allowed from localhost",
  }),
  policy({
    method: "POST",
    path: "/api/shutdown",
    group: "system-network",
    tab: "none",
    localhostOnly: true,
    localhostMessage: "Shutdown is only allowed from localhost",
  }),
  policy({
    method: "POST",
    path: "/api/recovery/plan",
    group: "system-network",
    tab: "none",
    localhostOnly: true,
    localhostMessage: "Opening recovery plans is only allowed from localhost",
  }),
  policy({
    method: "GET",
    path: "/api/workflow-policy",
    group: "system-network",
    tab: "none",
    localhostOnly: true,
    localhostMessage: "Workflow policy setup is only allowed from localhost.",
  }),
  policy({
    method: "POST",
    path: "/api/workflow-policy",
    group: "system-network",
    tab: "none",
    localhostOnly: true,
    localhostMessage: "Workflow policy setup is only allowed from localhost",
  }),
  policy({ method: "GET", path: "/api/subagents", group: "system-network", tab: "none" }),
  policy({ method: "GET", path: "/api/subagents/config", group: "system-network", tab: "required" }),
  policy({
    method: "POST",
    path: "/api/subagents/config",
    group: "system-network",
    tab: "required",
    localhostOnly: true,
    localhostMessage: "Saving subagent launch-slot configuration is only allowed from localhost",
  }),
  policy({
    method: "POST",
    path: "/api/subagents/cancel",
    group: "system-network",
    tab: "required",
    localhostOnly: true,
    localhostMessage: "Cancelling subagent runs is only allowed from localhost",
  }),
  policy({
    method: "POST",
    path: "/api/subagents/dismiss",
    group: "system-network",
    tab: "required",
    localhostOnly: true,
    localhostMessage: "Dismissing retained subagent runs is only allowed from localhost",
  }),
  policy({ method: "GET", path: "/api/auth-providers", group: "system-network", tab: "none", ompUnsupported: true }),
  policy({
    method: "POST",
    path: "/api/auth-logout",
    group: "system-network",
    tab: "none",
    localhostOnly: true,
    localhostMessage: "Removing stored provider credentials is only allowed from localhost",
    ompUnsupported: true,
  }),
  policy({ method: "GET", path: "/api/settings", group: "system-network", tab: "draft-ok", ompUnsupported: true }),
  policy({ method: "POST", path: "/api/settings", group: "system-network", tab: "draft-ok", ompUnsupported: true }),
  policy({ method: "GET", path: "/api/scoped-models", group: "system-network", tab: "draft-ok" }),
  // Writes Pi's settings.json files; OMP keeps its model scope in its own settings.
  policy({ method: "PUT", path: "/api/scoped-models", group: "system-network", tab: "draft-ok", ompUnsupported: true }),
  // Resolves unsaved patterns for the editor preview; reads no settings and writes nothing.
  policy({ method: "POST", path: "/api/scoped-models/resolve", group: "system-network", tab: "draft-ok" }),
  policy({ method: "GET", path: "/api/themes", group: "system-network", tab: "draft-ok" }),
  policy({
    method: "POST",
    path: "/api/themes/custom",
    group: "system-network",
    tab: "required",
    localhostOnly: true,
    localhostMessage: "Saving custom themes is only allowed from localhost",
  }),
  policy({
    method: "DELETE",
    path: "/api/git-worktrees",
    group: "system-network",
    tab: "draft-ok",
    localhostOnly: true,
    localhostMessage: "Removing Git worktrees is only allowed from localhost",
  }),
  policy({ method: "GET", path: "/api/webui-output-mode", group: "system-network", tab: "none" }),
  policy({ method: "PUT", path: "/api/webui-output-mode", group: "system-network", tab: "none" }),
  policy({ method: "GET", path: "/api/webui-defaults", group: "system-network", tab: "none" }),
  policy({ method: "PUT", path: "/api/webui-defaults", group: "system-network", tab: "none" }),
  policy({ method: "GET", path: "/api/interface-preferences", group: "system-network", tab: "none" }),
  policy({ method: "PUT", path: "/api/interface-preferences", group: "system-network", tab: "none" }),
]);

/**
 * Canonical map of non-GET localhost-only mutation routes to their exact 403
 * error messages. Derived directly from `ROUTE_POLICIES` so `requireLocalhostRoute`
 * and `enforceRoutePolicyPreamble` always agree.
 */
export const LOCALHOST_ONLY_POST_ROUTES = new Map(
  ROUTE_POLICIES
    .filter((entry) => entry.localhostOnly && typeof entry.path === "string" && entry.method !== "GET")
    .map((entry) => [entry.path, entry.localhostMessage]),
);

const EXACT_POLICIES = new Map();
const PATTERN_POLICIES = [];
for (const entry of ROUTE_POLICIES) {
  if (typeof entry.path === "string") {
    const key = `${entry.method} ${entry.path}`;
    if (EXACT_POLICIES.has(key)) throw new Error(`Duplicate route policy entry for ${key}`);
    EXACT_POLICIES.set(key, entry);
  } else {
    PATTERN_POLICIES.push(entry);
  }
}

/** Matches a request method and pathname against `ROUTE_POLICIES`. */
export function matchRoutePolicy(method, pathname) {
  const normalizedMethod = String(method || "GET").toUpperCase();
  const normalizedPath = String(pathname || "");
  const exact = EXACT_POLICIES.get(`${normalizedMethod} ${normalizedPath}`);
  if (exact) return exact;
  for (const entry of PATTERN_POLICIES) {
    if (entry.method === normalizedMethod && entry.path.test(normalizedPath)) return entry;
  }
  return null;
}

function defaultIsLocalAddress(address = "") {
  const normalized = String(address || "").trim().toLowerCase();
  if (!normalized) return false;
  if (normalized === "::1" || normalized === "localhost") return true;
  if (normalized.startsWith("127.")) return true;
  if (normalized.startsWith("::ffff:127.")) return true;
  return normalized === "::ffff:127.0.0.1";
}

function makePolicyError(statusCode, message, details = {}) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.userMessage = message;
  error.trust = details;
  return error;
}

/**
 * Enforces canonical route policies once at `/api/*` dispatch (after remote PIN
 * authentication so unauthenticated callers cannot probe the backend).
 *
 * Returns the matched policy (or null when no declarative entry applies).
 */
export function enforceRoutePolicyPreamble(
  req,
  url,
  {
    agent = "pi",
    isLocalRequest,
    startupProbeEnabled = false,
  } = {},
) {
  const pathname = typeof url === "string" ? url : String(url?.pathname || "");
  if (!pathname.startsWith("/api/")) return null;
  const method = String(req?.method || "GET").toUpperCase();
  const matched = matchRoutePolicy(method, pathname);

  // OMP 501 runs after remote auth and before localhost checks to preserve
  // existing error semantics across all Pi-management routes.
  if (
    agent === "omp"
    && (matched?.ompUnsupported || pathname.startsWith("/api/update") || pathname.startsWith("/api/optional-feature"))
  ) {
    throw makePolicyError(501, matched?.ompMessage || OMP_UNSUPPORTED_MESSAGE, { guard: "omp-unsupported" });
  }

  if (matched?.requiresStartupProbe && !startupProbeEnabled) return null;

  if (matched?.localhostOnly) {
    const local = typeof isLocalRequest === "function"
      ? isLocalRequest(req)
      : defaultIsLocalAddress(req?.socket?.remoteAddress);
    if (!local) {
      throw makePolicyError(403, matched.localhostMessage || "This action is only allowed from localhost", { guard: "localhost" });
    }
  }

  return matched;
}
