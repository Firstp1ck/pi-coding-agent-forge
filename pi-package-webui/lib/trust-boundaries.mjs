import { ProjectTrustStore } from "@earendil-works/pi-coding-agent";

export const TRUST_GUARD_TYPES = new Set([
  "none",
  "confirmation",
  "localhost",
  "trusted-context",
  "feature-flag",
  "upstream-rpc",
  "read-only",
]);

/** HTTP POST routes that mutate server state and require a localhost client. */
export const LOCALHOST_ONLY_POST_ROUTES = new Map([
  ["/api/network/open", "Opening to the network is only allowed from localhost"],
  ["/api/network/close", "Closing network access is only allowed from localhost"],
  ["/api/remote-auth/settings", "Remote PIN authentication settings are only allowed from localhost"],
  ["/api/workflow-policy", "Workflow policy setup is only allowed from localhost"],
  ["/api/subagents/config", "Saving subagent launch-slot configuration is only allowed from localhost"],
  ["/api/subagents/cancel", "Cancelling subagent runs is only allowed from localhost"],
  ["/api/subagents/dismiss", "Dismissing retained subagent runs is only allowed from localhost"],
  ["/api/recovery/plan", "Opening recovery plans is only allowed from localhost"],
  ["/api/restart", "Restart is only allowed from localhost"],
  ["/api/update", "Updating Pi from the Web UI is only allowed from localhost"],
  ["/api/component-update", "Component updates are only allowed from localhost"],
  ["/api/update/plan", "Creating update plans is only allowed from localhost"],
  ["/api/update/apply", "Applying updates is only allowed from localhost"],
  ["/api/update/rollback", "Rolling back updates is only allowed from localhost"],
  ["/api/shutdown", "Shutdown is only allowed from localhost"],
  ["/api/optional-feature-install", "Installing optional Web UI features is only allowed from localhost"],
  ["/api/optional-feature-migration/recheck", "Rechecking optional feature migration is only allowed from localhost"],
  ["/api/optional-feature-migration/dismiss", "Dismissing optional feature migration is only allowed from localhost"],
  ["/api/skill-file", "Saving skill files is only allowed from localhost"],
  ["/api/files", "Deleting files from the Web UI is only allowed from localhost"],
  ["/api/files/content", "Saving files from the Web UI is only allowed from localhost"],
  ["/api/files/create", "Creating files from the Web UI is only allowed from localhost"],
  ["/api/files/move", "Moving files from the Web UI is only allowed from localhost"],
  ["/api/files/open-default", "Opening files in the default editor is only allowed from localhost"],
  ["/api/session-delete", "Deleting sessions is only allowed from localhost"],
  ["/api/auth-logout", "Removing stored provider credentials is only allowed from localhost"],
  ["/api/themes/custom", "Saving custom themes is only allowed from localhost"],
]);

export const REMOTE_SHELL_WARNING =
  "This Web UI client is not on localhost. Shell commands run on the server as the Web UI process user.";

/** Guards enforced before native slash commands run; confirmation stays handler-specific. */
export const DISPATCH_TRUST_GUARDS = new Set(["localhost", "trusted-context"]);

export function isLocalAddress(address = "") {
  const normalized = String(address || "").trim().toLowerCase();
  if (!normalized) return false;
  if (normalized === "::1" || normalized === "localhost") return true;
  if (normalized.startsWith("127.")) return true;
  if (normalized.startsWith("::ffff:127.")) return true;
  return normalized === "::ffff:127.0.0.1";
}

export function isLocalRequest(req) {
  return isLocalAddress(req?.socket?.remoteAddress);
}

function validAuthorityPort(value) {
  return /^\d{1,5}$/.test(value) && Number(value) <= 65_535;
}

/** Accepts only localhost, 127/8, or IPv6 loopback HTTP Host authorities. */
export function isLoopbackHostAuthority(authority = "") {
  const value = String(authority || "").trim();
  if (!value || /[\s,@/\\]/.test(value)) return false;

  let host = value;
  if (value.startsWith("[")) {
    const closingBracket = value.indexOf("]");
    if (closingBracket < 0) return false;
    host = value.slice(1, closingBracket);
    const suffix = value.slice(closingBracket + 1);
    if (suffix && (!suffix.startsWith(":") || !validAuthorityPort(suffix.slice(1)))) return false;
    if (!suffix && closingBracket !== value.length - 1) return false;
    try {
      return new URL(`http://[${host}]`).hostname.toLowerCase() === "[::1]";
    } catch {
      return false;
    }
  }

  const separator = value.lastIndexOf(":");
  if (separator >= 0) {
    if (value.indexOf(":") !== separator || !validAuthorityPort(value.slice(separator + 1))) return false;
    host = value.slice(0, separator);
  }
  const normalizedHost = host.toLowerCase().replace(/\.$/, "");
  if (normalizedHost === "localhost") return true;
  const octets = normalizedHost.split(".");
  return octets.length === 4
    && octets.every((octet) => /^(?:0|[1-9]\d{0,2})$/.test(octet) && Number(octet) <= 255)
    && Number(octets[0]) === 127;
}

export function makeTrustError(statusCode, message, details = {}) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.trust = details;
  return error;
}

export function requireLocalhost(req, message = "This action is only allowed from localhost") {
  if (!isLocalRequest(req)) throw makeTrustError(403, message, { guard: "localhost" });
}

/**
 * Enforces the localhost guard registered for `pathname`.
 *
 * Throws a plain Error when the route is not registered: a missing registry
 * entry is a programming error, and silently skipping the guard would expose a
 * localhost-only mutation to network clients.
 */
export function requireLocalhostRoute(req, pathname) {
  const message = LOCALHOST_ONLY_POST_ROUTES.get(pathname);
  if (!message) throw new Error(`Localhost route guard is not registered for ${pathname}`);
  requireLocalhost(req, message);
}

const WILDCARD_BIND_HOSTS = new Set(["", "0.0.0.0", "::", "[::]"]);
const DEFAULT_HTTP_PORTS = new Set(["80", "443"]);
const JSON_BODY_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const SAFE_METHODS = new Set(["GET", "HEAD"]);
const ACCEPTED_FETCH_SITES = new Set(["same-origin", "none"]);

function headerValue(req, name) {
  const value = req?.headers?.[name];
  return Array.isArray(value) ? value[0] : value;
}

export function isWildcardBindHost(host = "") {
  return WILDCARD_BIND_HOSTS.has(String(host ?? "").trim().toLowerCase());
}

/** Formats an interface address as a Host literal: IPv6 bracketed, zone id dropped. */
export function hostLiteralForAddress(address = "") {
  const value = String(address || "").trim();
  if (!value.includes(":")) return value;
  return `[${value.replace(/^\[|\]$/g, "").replace(/%.*$/, "")}]`;
}

/**
 * Parses an HTTP Host-style authority into `{ hostname, port }`.
 *
 * The hostname is lowercased, IPv6 literals are bracketed and canonical, and a
 * trailing DNS dot is removed. `port` is a decimal string or null when omitted.
 * Returns null for anything that is not a bare authority (userinfo, paths,
 * unbracketed IPv6, zone ids, invalid ports).
 */
export function parseHostAuthority(value) {
  const text = String(value ?? "").trim();
  if (!text || text.length > 300 || /[\s,@/\\?#%*]/.test(text)) return null;
  let host;
  let port = null;
  if (text.startsWith("[")) {
    const close = text.indexOf("]");
    if (close < 0) return null;
    host = text.slice(0, close + 1);
    const rest = text.slice(close + 1);
    if (rest) {
      if (!rest.startsWith(":")) return null;
      port = rest.slice(1);
    }
  } else {
    const separator = text.indexOf(":");
    if (separator !== text.lastIndexOf(":")) return null;
    if (separator >= 0) {
      host = text.slice(0, separator);
      port = text.slice(separator + 1);
    } else {
      host = text;
    }
  }
  if (port !== null && !validAuthorityPort(port)) return null;
  let hostname;
  try {
    hostname = new URL(`http://${host}/`).hostname;
  } catch {
    return null;
  }
  if (!hostname.startsWith("[")) hostname = hostname.replace(/\.$/, "");
  if (!hostname) return null;
  return { hostname, port: port === null ? null : String(Number(port)) };
}

/** Default HTTP(S) ports compare equal to an omitted port because scheme is not compared. */
function comparablePort(port) {
  return port === null || port === undefined || DEFAULT_HTTP_PORTS.has(String(port)) ? null : String(port);
}

/**
 * Normalizes one `--allowed-host` / `PI_WEBUI_ALLOWED_HOSTS` entry.
 * A bare host matches any port; `host:port` matches only that port.
 * Throws an Error naming `source` for entries that cannot be a Host authority.
 */
export function normalizeAllowedHostEntry(value, source = "--allowed-host") {
  const raw = String(value ?? "").trim();
  const parsed = parseHostAuthority(raw);
  if (!parsed || parsed.port === "0" || isWildcardBindHost(parsed.hostname)) {
    throw new Error(`Invalid ${source} entry ${JSON.stringify(raw)}: expected host or host:port (bracket IPv6 addresses, for example [2001:db8::1]:8787).`);
  }
  return { ...parsed, label: parsed.port === null ? parsed.hostname : `${parsed.hostname}:${parsed.port}` };
}

/** Parses repeatable values that may each hold comma-separated entries; duplicates are removed. */
export function parseAllowedHostList(values, source = "--allowed-host") {
  const entries = new Map();
  for (const value of Array.isArray(values) ? values : [values]) {
    for (const item of String(value ?? "").split(",")) {
      if (!item.trim()) continue;
      const entry = normalizeAllowedHostEntry(item, source);
      entries.set(entry.label, entry);
    }
  }
  return [...entries.values()];
}

/**
 * Decides whether an HTTP Host header names this server.
 *
 * `context.bindHosts` holds the configured/current bind hosts (wildcards are
 * ignored), `context.interfaceAddresses` the local interface addresses that are
 * reachable while network access is open, and `context.allowedHosts` the parsed
 * `--allowed-host` entries. Loopback authorities are always allowed.
 */
export function isAllowedHostAuthority(authority, context = {}) {
  if (isLoopbackHostAuthority(authority)) return true;
  const parsed = parseHostAuthority(authority);
  if (!parsed) return false;
  const literals = [
    ...(context.bindHosts || []).filter((host) => !isWildcardBindHost(host)),
    ...(context.interfaceAddresses || []).map(hostLiteralForAddress),
  ];
  for (const literal of literals) {
    if (parseHostAuthority(hostLiteralForAddress(literal))?.hostname === parsed.hostname) return true;
  }
  return (context.allowedHosts || []).some((entry) => entry.hostname === parsed.hostname
    && (entry.port === null || comparablePort(entry.port) === comparablePort(parsed.port)));
}

/** True when the request declares a body via a positive Content-Length or any Transfer-Encoding. */
export function requestCarriesBody(req) {
  if (headerValue(req, "transfer-encoding")) return true;
  const length = Number.parseInt(String(headerValue(req, "content-length") ?? ""), 10);
  return Number.isFinite(length) && length > 0;
}

function displayHeader(value) {
  return JSON.stringify(String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 200));
}

function rejectRequest(statusCode, reason, message) {
  return { allowed: false, statusCode, reason, message };
}

/**
 * Admission policy shared by every `/api/*` request.
 *
 * Order: Host allowlist, Origin authority, Sec-Fetch-Site on mutations, then
 * JSON Content-Type on mutations that carry a body. Forwarding headers
 * (`X-Forwarded-*`, `Forwarded`) are never consulted. Returns
 * `{ allowed: true }` or `{ allowed: false, statusCode, reason, message }`
 * where reason is one of host, origin, fetch-site, content-type.
 */
export function evaluateApiRequestTrust(req, context = {}) {
  const host = headerValue(req, "host");
  if (!isAllowedHostAuthority(host, context)) {
    return rejectRequest(403, "host", host
      ? `Host ${displayHeader(host)} is not allowed for Pi Web UI API requests. If you reach Pi Web UI through this name, restart it with --allowed-host <host[:port]> or add the host to PI_WEBUI_ALLOWED_HOSTS.`
      : "Pi Web UI API requests require a Host header.");
  }
  const hostAuthority = parseHostAuthority(host);

  const origin = headerValue(req, "origin");
  if (origin !== undefined) {
    let originUrl = null;
    try {
      originUrl = new URL(String(origin));
    } catch {
      // Opaque ("null") or malformed origins cannot match the Host authority.
    }
    const originHostname = originUrl && /^https?:$/.test(originUrl.protocol) ? originUrl.hostname.replace(/\.$/, "") : "";
    const matches = originHostname
      && hostAuthority
      && originHostname === hostAuthority.hostname
      && comparablePort(originUrl.port || null) === comparablePort(hostAuthority.port);
    if (!matches) return rejectRequest(403, "origin", `Cross-origin Pi Web UI API requests are blocked (Origin ${displayHeader(origin)} does not match Host ${displayHeader(host)}).`);
  }

  const method = String(req?.method || "GET").toUpperCase();
  if (!SAFE_METHODS.has(method)) {
    const fetchSite = String(headerValue(req, "sec-fetch-site") ?? "").trim().toLowerCase();
    if (fetchSite && !ACCEPTED_FETCH_SITES.has(fetchSite)) {
      return rejectRequest(403, "fetch-site", `Pi Web UI API changes are only accepted from the same origin (Sec-Fetch-Site: ${fetchSite}).`);
    }
  }

  if (JSON_BODY_METHODS.has(method) && requestCarriesBody(req)) {
    const contentType = String(headerValue(req, "content-type") ?? "").split(";", 1)[0].trim().toLowerCase();
    if (contentType !== "application/json") {
      return rejectRequest(415, "content-type", "Pi Web UI API request bodies require Content-Type: application/json.");
    }
  }
  return { allowed: true };
}

/** Throws a trust error (with `trust.reason`) when `evaluateApiRequestTrust` rejects the request. */
export function assertApiRequestTrust(req, context = {}) {
  const verdict = evaluateApiRequestTrust(req, context);
  if (!verdict.allowed) throw makeTrustError(verdict.statusCode, verdict.message, { guard: "request-trust", reason: verdict.reason });
  return verdict;
}

/** Uses the installed Pi trust store, including nearest-ancestor decisions. */
export function projectTrustDecision(cwd, agentDir) {
  try {
    return new ProjectTrustStore(agentDir).get(cwd) === true;
  } catch {
    // A malformed, unreadable, or lock-contended trust store must never grant access.
    return false;
  }
}

export function nativeParitySurfaces(matrix) {
  return Array.isArray(matrix?.surfaces) ? matrix.surfaces : [];
}

export function guardsForNativeCommand(commandName, matrix) {
  const surface = nativeParitySurfaces(matrix).find(
    (item) => item?.kind === "slash-command" && item.command?.name === commandName,
  );
  return Array.isArray(surface?.guards) ? surface.guards : ["none"];
}

export function evaluateDispatchTrustGuards(guards, context = {}) {
  const relevant = (guards || []).filter((guard) => DISPATCH_TRUST_GUARDS.has(guard));
  if (!relevant.length) return { allowed: true, blocked: [], warnings: [] };
  return evaluateTrustGuards(relevant, context);
}

export function evaluateTrustGuards(guards, context = {}) {
  const blocked = [];
  const warnings = [];
  const isLocal = context.isLocal === true;
  const confirmed = context.confirmed === true;
  const networkOpen = context.networkOpen === true;

  for (const guard of guards || []) {
    if (!TRUST_GUARD_TYPES.has(guard)) continue;
    switch (guard) {
      case "none":
      case "read-only":
      case "upstream-rpc":
      case "feature-flag":
        break;
      case "localhost":
        if (!isLocal) blocked.push(guard);
        break;
      case "trusted-context":
        if (!isLocal) blocked.push(guard);
        break;
      case "confirmation":
        if (!confirmed) blocked.push(guard);
        break;
      default:
        break;
    }
  }

  if (!isLocal && networkOpen && (guards || []).some((guard) => guard === "trusted-context" || guard === "localhost")) {
    warnings.push(REMOTE_SHELL_WARNING);
  }

  return { allowed: blocked.length === 0, blocked, warnings };
}

export function trustBlockMessage(commandName, blockedGuards = []) {
  if (blockedGuards.includes("localhost") || blockedGuards.includes("trusted-context")) {
    return `/${commandName} is blocked for non-localhost browser clients. Connect via localhost or use the Pi TUI.`;
  }
  if (blockedGuards.includes("confirmation")) {
    return `/${commandName} requires explicit confirmation before it can run from the Web UI.`;
  }
  return `/${commandName} is blocked by Web UI trust policy.`;
}

export function assertNativeCommandTrust(req, commandName, matrix, options = {}) {
  const guards = guardsForNativeCommand(commandName, matrix);
  const evaluation = evaluateDispatchTrustGuards(guards, {
    isLocal: isLocalRequest(req),
    confirmed: options.confirmed === true,
    networkOpen: options.networkOpen === true,
  });
  if (evaluation.allowed) return evaluation;
  throw makeTrustError(403, trustBlockMessage(commandName, evaluation.blocked), {
    guard: evaluation.blocked[0],
    command: commandName,
    blocked: evaluation.blocked,
    warnings: evaluation.warnings,
  });
}

export function remoteShellTrustWarning(req, networkOpen = false) {
  if (isLocalRequest(req) || !networkOpen) return undefined;
  return REMOTE_SHELL_WARNING;
}
