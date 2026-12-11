import assert from "node:assert/strict";
import {
  LOCALHOST_ONLY_POST_ROUTES,
  assertApiRequestTrust,
  evaluateApiRequestTrust,
  hostLiteralForAddress,
  isAllowedHostAuthority,
  isWildcardBindHost,
  normalizeAllowedHostEntry,
  parseAllowedHostList,
  parseHostAuthority,
  requestCarriesBody,
  requireLocalhostRoute,
} from "../lib/trust-boundaries.mjs";

function req({ method = "GET", headers = {}, remoteAddress = "127.0.0.1" } = {}) {
  return { method, headers: { host: "127.0.0.1:8787", ...headers }, socket: { remoteAddress } };
}

const loopbackOnly = { bindHosts: ["127.0.0.1"], interfaceAddresses: [], allowedHosts: [] };
const lanOpen = {
  bindHosts: ["0.0.0.0"],
  interfaceAddresses: ["192.168.1.20", "fd00::20", "fe80::1"],
  allowedHosts: parseAllowedHostList(["pi.example.com", "proxy.example.com:8443"], "--allowed-host"),
};

function verdict(request, context = loopbackOnly) {
  const result = evaluateApiRequestTrust(request, context);
  return result.allowed ? 200 : result.statusCode;
}

// Authority parsing: lowercase, trailing dot, IPv6 brackets, ports.
assert.deepEqual(parseHostAuthority("Pi.Example.COM."), { hostname: "pi.example.com", port: null });
assert.deepEqual(parseHostAuthority("pi.example.com:08443"), { hostname: "pi.example.com", port: "8443" });
assert.deepEqual(parseHostAuthority("[FD00::0020]:8787"), { hostname: "[fd00::20]", port: "8787" });
for (const invalid of ["", " ", "fd00::20", "user@host", "host/path", "host:99999", "host:", "[::1", "[fe80::1%eth0]", "a,b", "host:12:13"]) {
  assert.equal(parseHostAuthority(invalid), null, `${JSON.stringify(invalid)} must not parse as a Host authority`);
}

// --allowed-host / PI_WEBUI_ALLOWED_HOSTS normalization and startup validation.
assert.deepEqual(normalizeAllowedHostEntry(" PI.example.com. ", "--allowed-host"), { hostname: "pi.example.com", port: null, label: "pi.example.com" });
assert.deepEqual(normalizeAllowedHostEntry("[2001:DB8::1]:9000", "PI_WEBUI_ALLOWED_HOSTS"), { hostname: "[2001:db8::1]", port: "9000", label: "[2001:db8::1]:9000" });
for (const invalid of ["", "http://pi.example.com", "pi.example.com/", "pi.example.com:0", "pi.example.com:70000", "2001:db8::1", "*.example.com"]) {
  assert.throws(() => normalizeAllowedHostEntry(invalid, "--allowed-host"), /--allowed-host/, `${JSON.stringify(invalid)} must be rejected at startup`);
}
assert.deepEqual(parseAllowedHostList(["a.example, b.example:81", "", " a.example "], "PI_WEBUI_ALLOWED_HOSTS").map((entry) => entry.label), ["a.example", "b.example:81"]);
assert.throws(() => parseAllowedHostList(["ok.example,bad host"], "PI_WEBUI_ALLOWED_HOSTS"), /PI_WEBUI_ALLOWED_HOSTS.*"bad host"/);

assert.equal(isWildcardBindHost("0.0.0.0"), true);
assert.equal(isWildcardBindHost("::"), true);
assert.equal(isWildcardBindHost("[::]"), true);
assert.equal(isWildcardBindHost("127.0.0.1"), false);
assert.equal(hostLiteralForAddress("fd00::20"), "[fd00::20]");
assert.equal(hostLiteralForAddress("fe80::1%eth0"), "[fe80::1]");
assert.equal(hostLiteralForAddress("192.168.1.20"), "192.168.1.20");

// Allowed Host set: loopback, bind host, interface addresses (IPv4 + IPv6), configured hosts.
for (const host of ["localhost", "localhost:1", "127.0.0.1:8787", "127.42.0.1", "[::1]:8787"]) {
  assert.equal(isAllowedHostAuthority(host, loopbackOnly), true, `${host} is loopback`);
}
assert.equal(isAllowedHostAuthority("192.168.1.20:8787", loopbackOnly), false, "LAN Host is not allowed while bound to loopback");
assert.equal(isAllowedHostAuthority("192.168.1.20:8787", lanOpen), true, "IPv4 interface Host is allowed when the network is open");
assert.equal(isAllowedHostAuthority("[fd00::20]:8787", lanOpen), true, "IPv6 interface Host is allowed when the network is open");
assert.equal(isAllowedHostAuthority("[fe80::1]:8787", lanOpen), true, "link-local IPv6 interface Host is allowed without a zone id");
assert.equal(isAllowedHostAuthority("mybox.lan:8787", { ...loopbackOnly, bindHosts: ["MyBox.lan"] }), true, "a non-wildcard --host is allowed");
assert.equal(isAllowedHostAuthority("0.0.0.0:8787", lanOpen), false, "wildcard bind hosts never become Host authorities");
assert.equal(isAllowedHostAuthority("pi.example.com", lanOpen), true, "bare configured host matches the default port");
assert.equal(isAllowedHostAuthority("PI.example.com.:9999", lanOpen), true, "bare configured host matches any port");
assert.equal(isAllowedHostAuthority("proxy.example.com:8443", lanOpen), true, "host:port matches the exact port");
assert.equal(isAllowedHostAuthority("proxy.example.com:8444", lanOpen), false, "host:port rejects other ports");
assert.equal(isAllowedHostAuthority("proxy.example.com", lanOpen), false, "host:port rejects the default port");
const explicit443 = { ...loopbackOnly, allowedHosts: parseAllowedHostList(["proxy.example:443"], "--allowed-host") };
assert.equal(isAllowedHostAuthority("proxy.example:443", explicit443), true, "explicit :443 allowlist entry matches :443");
assert.equal(isAllowedHostAuthority("proxy.example:80", explicit443), false, "explicit :443 allowlist entry must reject :80");
assert.equal(isAllowedHostAuthority("proxy.example", explicit443), false, "explicit :443 allowlist entry must reject omitted port");
assert.equal(verdict(req({ headers: { host: "proxy.example:80" } }), explicit443), 403);
assert.equal(verdict(req({ headers: { host: "proxy.example" } }), explicit443), 403);
assert.equal(verdict(req({ method: "POST", headers: { host: "proxy.example:443", origin: "https://proxy.example" } }), explicit443), 200, "Origin default-port matching still works once Host matches :443");
const explicit80 = { ...loopbackOnly, allowedHosts: parseAllowedHostList(["proxy.example:80"], "--allowed-host") };
assert.equal(isAllowedHostAuthority("proxy.example:80", explicit80), true, "explicit :80 allowlist entry matches :80");
assert.equal(isAllowedHostAuthority("proxy.example:443", explicit80), false, "explicit :80 allowlist entry must reject :443");
assert.equal(isAllowedHostAuthority("proxy.example", explicit80), false, "explicit :80 allowlist entry must reject omitted port");
assert.equal(isAllowedHostAuthority("attacker.example", lanOpen), false);
assert.equal(isAllowedHostAuthority(undefined, lanOpen), false, "missing Host fails closed");

// Host gate: actionable 403 that never trusts forwarding headers.
const rebound = evaluateApiRequestTrust(req({ headers: { host: "attacker.example:8787" } }), loopbackOnly);
assert.equal(rebound.allowed, false);
assert.equal(rebound.statusCode, 403);
assert.equal(rebound.reason, "host");
assert.match(rebound.message, /"attacker\.example:8787"/);
assert.match(rebound.message, /--allowed-host/);
assert.match(rebound.message, /PI_WEBUI_ALLOWED_HOSTS/);
assert.equal(
  verdict(req({ headers: { host: "attacker.example", "x-forwarded-host": "127.0.0.1:8787", forwarded: "host=127.0.0.1:8787;proto=http" } })),
  403,
  "spoofed forwarding headers must not admit a rejected Host",
);
assert.equal(
  verdict(req({ method: "POST", headers: { "x-forwarded-host": "attacker.example", "x-forwarded-proto": "https" } })),
  200,
  "forwarding headers are ignored rather than trusted on an allowed Host",
);
assert.equal(verdict(req({ headers: { host: "192.168.1.20:8787" } }), lanOpen), 200);
assert.equal(verdict(req({ headers: { host: "[fd00::20]:8787" } }), lanOpen), 200);

// Origin authority must match Host; scheme is intentionally ignored for TLS-terminating proxies.
assert.equal(verdict(req({ method: "POST", headers: { origin: "http://127.0.0.1:8787" } })), 200);
assert.equal(verdict(req({ method: "POST", headers: { host: "pi.example.com", origin: "https://pi.example.com" } }), lanOpen), 200, "https Origin through a TLS proxy matches the plain Host");
assert.equal(verdict(req({ method: "POST", headers: { host: "pi.example.com:443", origin: "https://pi.example.com" } }), lanOpen), 200, "explicit default port matches an omitted Origin port");
assert.equal(verdict(req({ method: "POST", headers: { host: "proxy.example.com:8443", origin: "https://proxy.example.com:8443" } }), lanOpen), 200);
assert.equal(verdict(req({ method: "POST", headers: { origin: "http://127.0.0.1:9999" } })), 403, "different Origin port is cross-origin");
assert.equal(verdict(req({ method: "POST", headers: { origin: "http://attacker.example:8787" } })), 403);
assert.equal(verdict(req({ headers: { origin: "http://attacker.example:8787" } })), 403, "Origin is checked on GET too");
assert.equal(verdict(req({ method: "POST", headers: { origin: "null" } })), 403, "opaque Origin fails closed");
assert.equal(evaluateApiRequestTrust(req({ method: "POST", headers: { origin: "http://attacker.example" } }), loopbackOnly).reason, "origin");

// Sec-Fetch-Site on mutations: only same-origin and none.
assert.equal(verdict(req({ method: "POST", headers: { "sec-fetch-site": "same-origin" } })), 200);
assert.equal(verdict(req({ method: "POST", headers: { "sec-fetch-site": "none" } })), 200);
assert.equal(verdict(req({ method: "POST", headers: { "sec-fetch-site": "same-site" } })), 403, "same-site is not same-origin on loopback");
assert.equal(verdict(req({ method: "DELETE", headers: { "sec-fetch-site": "cross-site" } })), 403);
assert.equal(verdict(req({ headers: { "sec-fetch-site": "cross-site" } })), 200, "GET reads keep route-specific Sec-Fetch-Site policies");
assert.equal(evaluateApiRequestTrust(req({ method: "PUT", headers: { "sec-fetch-site": "cross-site" } }), loopbackOnly).reason, "fetch-site");
// Node fetch sends sec-fetch-mode: cors without Origin or Sec-Fetch-Site; it must stay a non-browser caller.
assert.equal(verdict(req({ method: "POST", headers: { "sec-fetch-mode": "cors", "content-type": "application/json", "content-length": "2" } })), 200);

// Content-Type only applies when a mutation carries a body.
assert.equal(requestCarriesBody(req({ method: "POST" })), false);
assert.equal(requestCarriesBody(req({ method: "POST", headers: { "content-length": "0" } })), false);
assert.equal(requestCarriesBody(req({ method: "POST", headers: { "content-length": "12" } })), true);
assert.equal(requestCarriesBody(req({ method: "POST", headers: { "transfer-encoding": "chunked" } })), true);
assert.equal(verdict(req({ method: "POST" })), 200, "bodyless POST without Content-Type (remote-core.mjs openNetwork shape) is allowed");
assert.equal(verdict(req({ method: "POST", headers: { "content-length": "0" } })), 200, "explicit zero-length POST is allowed");
assert.equal(verdict(req({ method: "POST", headers: { "content-type": "application/json", "content-length": "17" } })), 200);
assert.equal(verdict(req({ method: "POST", headers: { "content-type": "Application/JSON; charset=utf-8", "content-length": "17" } })), 200);
const textPlain = evaluateApiRequestTrust(req({ method: "POST", headers: { "content-type": "text/plain", "content-length": "17" } }), loopbackOnly);
assert.equal(textPlain.statusCode, 415);
assert.equal(textPlain.reason, "content-type");
assert.equal(verdict(req({ method: "PUT", headers: { "content-type": "application/x-www-form-urlencoded", "content-length": "3" } })), 415);
assert.equal(verdict(req({ method: "PATCH", headers: { "transfer-encoding": "chunked" } })), 415, "chunked body without Content-Type is rejected");
assert.equal(verdict(req({ method: "POST", headers: { "content-type": "application/json-seq", "content-length": "3" } })), 415);
assert.equal(verdict(req({ headers: { "content-type": "text/plain", "content-length": "3" } })), 200, "GET bodies are not JSON mutation bodies");

// Precedence: Host first so rebinding attempts never reach other checks.
assert.equal(evaluateApiRequestTrust(req({ method: "POST", headers: { host: "attacker.example", "content-type": "text/plain", "content-length": "1" } }), loopbackOnly).reason, "host");

// assert form throws a trust error with the status and reason.
assert.throws(() => assertApiRequestTrust(req({ method: "POST", headers: { "sec-fetch-site": "cross-site" } }), loopbackOnly), (error) => error.statusCode === 403 && error.trust?.reason === "fetch-site");
assert.doesNotThrow(() => assertApiRequestTrust(req(), loopbackOnly));

// Remote clients are admitted by the gate (PIN auth and localhost guards still apply afterwards).
assert.equal(verdict(req({ method: "POST", remoteAddress: "192.168.1.30", headers: { host: "192.168.1.20:8787", origin: "http://192.168.1.20:8787", "sec-fetch-site": "same-origin", "content-type": "application/json", "content-length": "12" } }), lanOpen), 200);

// requireLocalhostRoute fails closed for unregistered paths.
assert.throws(() => requireLocalhostRoute(req(), "/api/not-registered"), /not registered/);
for (const pathname of ["/api/files/create", "/api/optional-feature-migration/recheck", "/api/optional-feature-migration/dismiss"]) {
  assert.ok(LOCALHOST_ONLY_POST_ROUTES.has(pathname), `${pathname} must be registered`);
}

console.log("request trust gate tests passed");
