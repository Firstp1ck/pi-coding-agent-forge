import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import test from "node:test";

const { default: releaseAur } = await import(process.env.RELEASE_AUR_BASELINE
  ? pathToFileURL(process.env.RELEASE_AUR_BASELINE).href : new URL("../core.ts", import.meta.url));

async function waitFor(check) {
  const end = Date.now() + 5000;
  while (!check()) {
    if (Date.now() > end) throw new Error("Private confirmation workflow deadline");
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

function withIsolatedHome(root) {
  const home = join(root, "home");
  mkdirSync(home, { recursive: true });
  const prevHome = process.env.HOME;
  const prevUserProfile = process.env.USERPROFILE;
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  return {
    home,
    restore() {
      if (prevHome === undefined) delete process.env.HOME;
      else process.env.HOME = prevHome;
      if (prevUserProfile === undefined) delete process.env.USERPROFILE;
      else process.env.USERPROFILE = prevUserProfile;
    },
  };
}

for (const approve of [false, true]) test(`pending plan confirmation ${approve ? "invalidated" : "declined"} cannot publish`, async () => {
  const root = mkdtempSync(join(tmpdir(), "release-aur-confirm-"));
  const isolated = withIsolatedHome(root);
  const calls = join(root, "calls");
  mkdirSync(join(root, "alpha"));
  writeFileSync(join(root, "alpha/PKGBUILD"), "pkgname=alpha\npkgver=1\npkgrel=1\n");
  writeFileSync(join(root, "aur-release-workflow.sh"), `printf '%s\\n' "$*" >> '${calls}'\nprintf 'AUR release summary:\\nalpha 1-1: PASS fixture only\\n'\n`);
  const controller = new AbortController();
  const commands = new Map();
  const notices = [];
  const core = releaseAur({ registerCommand(name, value) { commands.set(name, value); }, sendUserMessage() { throw new Error("Unexpected model request"); } }, { signal: () => controller.signal });
  let answer;
  const ctx = { cwd: root, hasUI: true, ui: {
    theme: { fg: (_color, text) => text },
    notify: message => notices.push(message),
    setWidget() {}, setStatus() {}, onTerminalInput: () => () => {},
    select: async title => {
      assert.match(title, /Publish to AUR/);
      return new Promise(resolve => { answer = resolve; });
    },
  } };
  try {
    const running = commands.get("release-aur").handler("publish alpha --chroot --repro --no-update-release", ctx);
    await waitFor(() => answer);
    assert.equal(readFileSync(calls, "utf8"), "--plan --target alpha --update-release --chroot --repro --no-update-release\n");
    if (approve) controller.abort();
    answer(approve ? "Yes, commit and push to AUR" : "No");
    await running;
    await waitFor(() => notices.some(message => /publish (cancelled|completed)/.test(message)));
    assert.equal(readFileSync(calls, "utf8"), "--plan --target alpha --update-release --chroot --repro --no-update-release\n",
      "an expired or declined confirmation must never execute the publish phase");
    assert.equal(readFileSync(join(root, "alpha/PKGBUILD"), "utf8"), "pkgname=alpha\npkgver=1\npkgrel=1\n");
  } finally {
    controller.abort(); core?.cancel?.();
    isolated.restore();
    if (existsSync(root)) rmSync(root, { recursive: true, force: true });
  }
});

// Use the native lifetime's throwing answer path, rather than a resolved stale Yes.
const { createReleaseLifetime } = await import("../native-lifetime.mjs");
function logsFor(home, cwd) {
  const dir = join(home, ".pi/agent/release-aur-logs");
  return existsSync(dir) ? readdirSync(dir).map(name => readFileSync(join(dir, name), "utf8"))
    .filter(text => text.includes(cwd)) : [];
}
for (const flow of ["publish", "create", "ssh"]) {
  for (const boundary of ["branch", "tree", "switch", "clear", "shutdown"]) {
    test(`${flow}: throwing dialog on ${boundary} records cancellation without stale effects`, async () => {
      await dialogFailure(flow, boundary);
    });
  }
  test(`${flow}: unexpected dialog failure keeps diagnostic crash log`, async () => {
    await dialogFailure(flow, "unexpected");
  });
}
async function dialogFailure(flow, boundary) {
  const root = mkdtempSync(join(tmpdir(), "release-aur-dialog-"));
  const isolated = withIsolatedHome(root);
  const calls = join(root, "calls");
  mkdirSync(join(root, "alpha"));
  writeFileSync(join(root, "alpha/PKGBUILD"), "pkgname=alpha\npkgver=1\npkgrel=1\n");
  writeFileSync(join(root, "aur-release-workflow.sh"), `printf '%s\\n' "$*" >> '${calls}'\nprintf 'AUR release summary:\\nalpha 1-1: PASS fixture only\\n'\n`);
  const lifetime = createReleaseLifetime();
  const owned = lifetime.signal;
  const commands = new Map();
  const notices = [];
  const core = releaseAur({ registerCommand: (name, command) => commands.set(name, command),
    sendUserMessage() { throw Error("Unexpected model request"); } }, { signal: () => owned });
  let settle, opened = false;
  const pendingDialog = () => lifetime.answer(owned, () => new Promise(resolve => { opened = true; settle = resolve; }));
  const ui = { theme: { fg: (_color, text) => text }, setWidget() {}, setStatus() {}, setWorkingMessage() {},
    onTerminalInput: () => () => {}, notify: message => { if (!owned.aborted) notices.push(message); },
    confirm: title => title.startsWith("Create/converge") ? true : pendingDialog(),
    select: pendingDialog };
  const ctx = { cwd: root, hasUI: true, ui };
  try {
    const running = commands.get(flow === "ssh" ? "release-aur-setup" : "release-aur").handler(
      flow === "ssh" ? "ssh" : flow === "create" ? "create alpha --push --no-agent-review" : "publish alpha --no-update-release", ctx);
    await waitFor(() => opened);
    const expectedCalls = flow === "ssh" ? "" : flow === "create"
      ? "--create --pkgbase alpha\n--plan --target alpha --update-release\n"
      : "--plan --target alpha --update-release --no-update-release\n";
    assert.equal(existsSync(calls) ? readFileSync(calls, "utf8") : "", expectedCalls);
    if (boundary === "unexpected") {
      // Reject from the real dialog promise with an unrelated failure.
      // lifetime.answer propagates this unchanged.
      settle(Promise.reject(new Error("Independent dialog failure")));
    } else {
      lifetime.invalidate();
      settle("Yes, commit and push to AUR");
    }
    const beforeNotices = notices.length;
    await running;
    const logs = logsFor(isolated.home, root);
    if (boundary === "unexpected") {
      const status = flow === "ssh" ? "setup-crashed" : flow === "create" ? "crashed-create" : "crashed";
      assert.equal(logs.length, 1);
      assert.ok(logs[0].includes(`status=${status}\n`));
      assert.ok(logs[0].includes("Independent dialog failure"));
    } else {
      const status = flow === "create" ? "cancelled-create-push" : "cancelled-publish-preflight";
      assert.equal(logs.length, flow === "ssh" ? 0 : 1);
      if (flow !== "ssh") assert.ok(logs[0].includes(`status=${status}\n`), logs[0]);
      assert.ok(!logs.some(text => /status=.*crashed/.test(text)));
      assert.equal(notices.length, beforeNotices, "cancelled native context cannot notify a later session");
    }
    assert.equal(existsSync(calls) ? readFileSync(calls, "utf8") : "", expectedCalls);
    assert.equal(readFileSync(join(root, "alpha/PKGBUILD"), "utf8"), "pkgname=alpha\npkgver=1\npkgrel=1\n");
  } finally {
    lifetime.invalidate(); core.cancel(); isolated.restore(); rmSync(root, { recursive: true, force: true });
  }
}
