import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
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

for (const approve of [false, true]) test(`pending plan confirmation ${approve ? "invalidated" : "declined"} cannot publish`, async () => {
  const root = mkdtempSync(join(tmpdir(), "release-aur-confirm-"));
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
    if (existsSync(root)) rmSync(root, { recursive: true, force: true });
  }
});
