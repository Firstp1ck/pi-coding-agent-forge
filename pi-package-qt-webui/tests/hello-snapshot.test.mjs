import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import test from "node:test";
import { createBackend } from "../lib/backend/main.mjs";
import { createThemeService } from "../lib/backend/themes.mjs";
import { sessionDirectoryFor } from "../lib/backend/sessions-index.mjs";
import { fakePiEntry } from "./helpers/backend-client.mjs";

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

for (const changeSelection of [false, true]) {
  test(`hello captures a coherent restored tab after asynchronous theme discovery${changeSelection ? " and selection" : ""}`, { timeout: 10_000 }, async t => {
    const root = await mkdtemp(path.join(os.tmpdir(), "qt-hello-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const env = { ...process.env, QT_WEBUI_SMOKE_MODE: "1", QT_WEBUI_PI_CLI_ENTRY: fakePiEntry,
      QT_WEBUI_CALLER_CWD: root, QT_WEBUI_FIXTURE_INITIAL_SESSION_DIRECTORY: root,
      PI_CODING_AGENT_DIR: path.join(root, "agent"), XDG_STATE_HOME: path.join(root, "state"),
      XDG_CONFIG_HOME: path.join(root, "config"), PI_WEBUI_SETTINGS_FILE: path.join(root, "webui.json") };
    const directory = sessionDirectoryFor(root, env);
    await mkdir(directory, { recursive: true });
    const savedFile = path.join(directory, "restored.jsonl");
    await writeFile(savedFile, JSON.stringify({ type: "session", version: 3, id: "restored", cwd: root }) + "\n");
    await mkdir(path.join(env.XDG_STATE_HOME, "qt-webui"), { recursive: true });
    await writeFile(path.join(env.XDG_STATE_HOME, "qt-webui", "state.json"), JSON.stringify({ tabs: [{ cwd: root, sessionFile: savedFile }], activeTab: 0 }));
    const input = new PassThrough();
    const output = new PassThrough();
    const entered = deferred();
    const release = deferred();
    const records = [];
    const waiters = [];
    output.setEncoding("utf8");
    output.on("data", chunk => {
      for (const line of chunk.trim().split("\n")) {
        const record = JSON.parse(line);
        records.push(record);
        for (const waiter of waiters.slice()) if (waiter.predicate(record)) {
          waiters.splice(waiters.indexOf(waiter), 1);
          waiter.resolve(record);
        }
      }
    });
    const waitFor = predicate => records.find(predicate) ?? new Promise(resolve => waiters.push({ predicate, resolve }));
    const backend = createBackend({ input, output, env, exit() {},
      createThemes: options => createThemeService({ ...options, resolveResources: async () => {
        entered.resolve();
        await release.promise;
        return { resources: [], projectTrusted: false };
      } }),
    });
    t.after(async () => { release.resolve(); await backend.shutdown(0, "test complete"); input.destroy(); output.destroy(); });
    backend.run();
    input.write(JSON.stringify({ v: 1, id: "hello-gated", type: "hello" }) + "\n");
    await entered.promise;
    await waitFor(event => event.type === "pi.status" && event.ready);
    assert.equal(records.some(record => record.id === "hello-gated"), false, "theme discovery still holds the hello response");
    let selected = backend.registry.active();
    if (changeSelection) {
      selected = backend.registry.open({ cwd: root });
      await waitFor(event => event.type === "pi.status" && event.tab === selected.id && event.ready);
    }
    const expected = backend.registry.list();
    const expectedDraftId = expected.tabs.find(tab => tab.id === selected.id).draftId;
    release.resolve();
    const response = await waitFor(record => record.id === "hello-gated");
    assert.equal(response.ok, true);
    assert.equal(response.data.tabs.activeTab, selected.id);
    assert.equal(response.data.selectionGeneration, expected.selectionGeneration);
    const tab = response.data.tabs.tabs.find(tab => tab.id === selected.id);
    assert.equal(tab.ready, true, "hello must not restore the pre-discovery stopped summary");
    assert.equal(tab.ready, response.data.session.ready);
    assert.equal(tab.statusKind, response.data.session.statusKind);
    assert.equal(tab.draftId, expectedDraftId, "hello retains the confirmed restored draft owner");
    const lastReplay = records.filter(record => record.type === "transcript.reset").at(-1);
    assert.equal(lastReplay.tab, selected.id);
    assert.equal(lastReplay.selectionGeneration, expected.selectionGeneration);
    assert.equal(records.indexOf(lastReplay) < records.indexOf(response), true);
  });
}
