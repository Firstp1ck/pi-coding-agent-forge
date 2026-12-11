import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { registerHooks } from "node:module";
import {
  DEFAULT_PORT,
  REMOTE_CONTROLS_PAYLOAD_TYPE,
  REMOTE_CONTROLS_STATUS_KEY,
  buildRemoteControlsPayload,
  buildRemoteWidgetLines,
  formatStatus,
  generateQrLines,
  parseRemoteArgs,
  remoteAuthQrUrl,
  requiresOpenConfirmation,
  selectLanUrl,
  tokenizeArgs,
} from "../lib/remote-core.mjs";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@firstpick/pi-utils/text") {
      return {
        shortCircuit: true,
        url: "data:text/javascript," + encodeURIComponent("export const truncate = (v, n) => String(v ?? '').slice(0, n);"),
      };
    }
    return next(specifier, context);
  },
});

const { createRemoteWebuiExtension } = await import("../index.ts");

test("tokenizeArgs handles quoted values", () => {
  assert.deepEqual(tokenizeArgs('status --name "mobile phone" --port 31500'), ["status", "--name", "mobile phone", "--port", "31500"]);
});

test("parseRemoteArgs defaults to open on the default port", () => {
  assert.deepEqual(parseRemoteArgs(""), {
    action: "open",
    port: DEFAULT_PORT,
    name: undefined,
    yes: false,
  });
});

test("parseRemoteArgs supports action, port, name, and confirmation bypass", () => {
  assert.deepEqual(parseRemoteArgs('status --port 31500 --name "mobile phone" --yes'), {
    action: "status",
    port: 31500,
    name: "mobile phone",
    yes: true,
  });
});

test("parseRemoteArgs supports numeric port shortcut", () => {
  assert.deepEqual(parseRemoteArgs("refresh 31501 -y"), {
    action: "refresh",
    port: 31501,
    name: undefined,
    yes: true,
  });
});

test("parseRemoteArgs supports Remote PIN auth actions", () => {
  assert.deepEqual(parseRemoteArgs("auth on --port 31502 --yes"), {
    action: "auth",
    port: 31502,
    name: undefined,
    yes: true,
    authEnabled: true,
  });
  assert.deepEqual(parseRemoteArgs("auth off"), {
    action: "auth",
    port: DEFAULT_PORT,
    name: undefined,
    yes: false,
    authEnabled: false,
  });
});

test("parseRemoteArgs rejects invalid ports, auth actions, and unknown options", () => {
  assert.throws(() => parseRemoteArgs("--port 70000"), /port/i);
  assert.throws(() => parseRemoteArgs("auth maybe"), /Unknown option|requires on or off/);
  assert.throws(() => parseRemoteArgs("--bogus"), /Unknown option/);
});

test("requiresOpenConfirmation is only bypassed for /remote --yes", () => {
  assert.equal(requiresOpenConfirmation(parseRemoteArgs("")), true);
  assert.equal(requiresOpenConfirmation(parseRemoteArgs("--yes")), false);
  assert.equal(requiresOpenConfirmation(parseRemoteArgs("status")), false);
});

test("selectLanUrl chooses the first HTTP LAN URL", () => {
  assert.equal(
    selectLanUrl({ networkUrls: ["ftp://ignored", "http://192.168.1.20:31415/", "http://10.0.0.5:31415/"] }),
    "http://192.168.1.20:31415/",
  );
});

test("remoteAuthQrUrl embeds an available remote PIN in a URL fragment auth link", () => {
  assert.equal(
    remoteAuthQrUrl("http://192.168.1.20:31415/", { auth: { enabled: true, pin: "1234" } }),
    "http://192.168.1.20:31415/remote-auth?return=%2F#pin=1234",
  );
  assert.equal(
    remoteAuthQrUrl("http://192.168.1.20:31415/tree?tab=abc", { auth: { enabled: true, pin: "1234" } }),
    "http://192.168.1.20:31415/remote-auth?return=%2Ftree%3Ftab%3Dabc#pin=1234",
  );
  assert.equal(
    remoteAuthQrUrl("http://192.168.1.20:31415/", { auth: { enabled: true } }),
    "http://192.168.1.20:31415/",
  );
});

test("formatStatus renders offline, online, and auth states", () => {
  assert.match(formatStatus({ online: false, url: "http://127.0.0.1:31415/", health: { error: "offline" } }), /Online:\s+no/);
  const onlineStatus = formatStatus({
    online: true,
    url: "http://192.168.1.20:31415/",
    health: { data: { webuiVersion: "0.3.8" } },
    network: { open: true, host: "0.0.0.0", port: 31415, networkUrls: ["http://192.168.1.20:31415/"], auth: { enabled: true, pin: "1234" } },
  });
  assert.match(onlineStatus, /open to LAN/);
  assert.match(onlineStatus, /Remote PIN auth: on · PIN 1234/);
});

test("buildRemoteControlsPayload declares browser control commands", () => {
  const payload = buildRemoteControlsPayload({ port: 31503 });
  assert.equal(payload.type, REMOTE_CONTROLS_PAYLOAD_TYPE);
  assert.equal(payload.featureId, "remoteWebui");
  assert.equal(payload.port, 31503);
  assert.equal(payload.commands.open, "/remote --port 31503");
  assert.equal(payload.commands.authOn, "/remote auth on --port 31503");
});

test("buildRemoteWidgetLines includes QR, URL, auth state, and close instruction", () => {
  const lines = buildRemoteWidgetLines({
    url: "http://192.168.1.20:31415/",
    qrLines: ["QR-A", "QR-B"],
    network: { auth: { enabled: true, pin: "1234" } },
    started: true,
  });
  assert(lines.includes("QR-A"));
  assert(lines.includes("http://192.168.1.20:31415/"));
  assert(lines.some((line) => line.includes("PIN 1234")));
  assert(lines.some((line) => line.includes("QR signs in")));
  assert(lines.some((line) => line.includes("/remote close")));
  assert(lines.some((line) => line.includes("Started a Pi Web UI server")));
});

test("generateQrLines accepts an injected QR module", async () => {
  const lines = await generateQrLines("http://example.test/", {
    qrcodeModule: {
      generate(value, options, callback) {
        assert.equal(value, "http://example.test/");
        assert.equal(options.small, true);
        callback("QR\nCODE");
      },
    },
  });
  assert.deepEqual(lines, ["QR", "CODE"]);
});

test("generateQrLines reports QR failures without duplicating the URL", async () => {
  const lines = await generateQrLines("http://example.test/", {
    qrcodeModule: {
      generate() {
        throw new Error("boom");
      },
    },
  });
  assert.deepEqual(lines, ["[QR generation failed: boom]"]);
});

test("extension asks whether to activate Remote PIN auth while opening /remote", async () => {
  let networkOpen = false;
  let authEnabled = false;
  let authCalls = 0;
  const server = createServer((req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.url === "/api/health" && req.method === "GET") return send(200, { ok: true, agent: "pi", webuiVersion: "0.11.6" });
    if (req.url === "/api/network" && req.method === "GET") {
      return send(200, {
        ok: true,
        data: {
          open: networkOpen,
          opening: false,
          closing: false,
          host: networkOpen ? "0.0.0.0" : "127.0.0.1",
          port: server.address().port,
          localUrl: `http://127.0.0.1:${server.address().port}/`,
          networkUrls: networkOpen ? [`http://192.168.1.44:${server.address().port}/`] : [],
          auth: { enabled: authEnabled, ...(authEnabled ? { pin: "4242" } : {}) },
        },
      });
    }
    if (req.url === "/api/remote-auth/settings" && req.method === "POST") {
      authCalls += 1;
      authEnabled = true;
      return send(200, { ok: true, data: { auth: { enabled: true, pin: "4242" } } });
    }
    if (req.url === "/api/network/open" && req.method === "POST") {
      networkOpen = true;
      return send(202, { ok: true, data: { opening: true } });
    }
    return send(404, { ok: false, error: "not found" });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();

  const commands = new Map();
  const confirms = [];
  const notifications = [];
  const widgets = new Map();
  createRemoteWebuiExtension({
    on() {},
    registerCommand(name, command) {
      commands.set(name, command);
    },
  });

  try {
    await commands.get("remote").handler(`--port ${port}`, {
      cwd: process.cwd(),
      hasUI: true,
      mode: "rpc",
      ui: {
        async confirm(title, message) {
          confirms.push({ title, message });
          return true;
        },
        setStatus() {},
        setWidget(key, lines) {
          widgets.set(key, lines);
        },
        notify(message, level) {
          notifications.push({ message, level });
        },
      },
    });

    assert.equal(confirms.length, 2, "should confirm both LAN open and Remote PIN auth activation");
    assert.equal(confirms[0].title, "Open Pi Web UI to LAN?");
    assert.equal(confirms[1].title, "Activate Remote PIN auth?");
    assert.equal(authCalls, 1, "confirming PIN auth prompt must call /api/network/auth");
    assert.ok(notifications.some((n) => n.level === "info" && n.message.includes(`http://192.168.1.44:${port}/`)));
    assert.ok(widgets.size > 0, "successful /remote open should render a QR widget");
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("extension publishes package-owned Remote WebUI browser controls only in RPC mode", () => {
  const events = new Map();
  createRemoteWebuiExtension({
    on(name, handler) {
      events.set(name, handler);
    },
    registerCommand() {},
  });

  const rpcStatuses = new Map();
  const rpcCtx = {
    mode: "rpc",
    ui: {
      setStatus(key, value) {
        rpcStatuses.set(key, value);
      },
    },
  };
  events.get("session_start")({}, rpcCtx);
  assert.deepEqual(
    JSON.parse(rpcStatuses.get(REMOTE_CONTROLS_STATUS_KEY)),
    buildRemoteControlsPayload({ port: DEFAULT_PORT }),
  );
  events.get("session_shutdown")({}, rpcCtx);
  assert.equal(rpcStatuses.get(REMOTE_CONTROLS_STATUS_KEY), undefined);

  const tuiStatuses = new Map();
  events.get("session_start")({}, {
    mode: "tui",
    ui: {
      setStatus(key, value) {
        tuiStatuses.set(key, value);
      },
    },
  });
  assert.equal(tuiStatuses.size, 0, "non-RPC modes must not publish RPC browser control status");
});
