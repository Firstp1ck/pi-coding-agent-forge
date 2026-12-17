import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import {
  WEBUI_WORKSPACE_LIMIT,
  WEBUI_WORKSPACE_TAB_LIMIT,
  computeWorkspaceV1Digest,
  deleteWebuiWorkspace,
  getWebuiWorkspace,
  inspectWebuiWorkspaces,
  isLegacyPathOnlyDescriptor,
  isV1RepresentableWorkspace,
  listWebuiWorkspaces,
  normalizeWebuiWorkspaces,
  readWebuiWorkspaces,
  readWebuiWorkspacesStrict,
  saveWebuiWorkspace,
  verifyWebuiWorkspaceSnapshot,
  webuiWorkspacesFile,
} from "../lib/webui-workspaces.mjs";

function tab(id, cwd, index = 1, extra = {}) {
  return {
    id,
    index,
    title: `Tab ${index}`,
    titleSource: "explicit",
    conversationStarted: index % 2 === 0,
    cwd,
    sessionFile: path.join(cwd, `${id}.jsonl`),
    ...extra,
  };
}

const root = await mkdtemp(path.join(tmpdir(), "pi-webui-workspaces-"));
const storageFile = path.join(root, "nested", "workspaces.json");
const corruptFile = path.join(root, "corrupt", "workspaces.json");
const futureFile = path.join(root, "future", "workspaces.json");
const strictFile = path.join(root, "strict", "workspaces.json");
const concurrentFile = path.join(root, "concurrent.json");

try {
  assert.equal(webuiWorkspacesFile({ PI_WEBUI_WORKSPACES_FILE: "~/workspace-file.json" }), path.resolve(homedir(), "workspace-file.json"));
  assert.equal(webuiWorkspacesFile({ XDG_CONFIG_HOME: path.join(root, "xdg") }), path.join(root, "xdg", "pi-webui", "workspaces.json"));

  const oversizedTabs = Array.from({ length: WEBUI_WORKSPACE_TAB_LIMIT + 3 }, (_, index) => tab(`tab-${index}`, root, index + 1, { sessionId: `sess-${index}` }));
  assert.deepEqual(isV1RepresentableWorkspace({ tabs: [] }), { representable: false, reason: "zero_tabs" });
  assert.deepEqual(isV1RepresentableWorkspace({ tabs: oversizedTabs }), { representable: false, reason: "over_tab_limit" });
  assert.deepEqual(isV1RepresentableWorkspace({ tabs: [tab("t-1", root, 1, { sessionId: "s-1" })] }), { representable: true, reason: null });

  const normalized = normalizeWebuiWorkspaces({
    version: 1,
    workspaces: [{
      id: "ws-normalized",
      name: ` ${"n".repeat(200)} `,
      savedAt: new Date().toISOString(),
      activeTabId: "tab-0",
      tabs: oversizedTabs,
      groups: [{ title: " Group ", tabIds: ["tab-0", "tab-0", "unknown"] }],
    }],
  });
  assert.equal(normalized.version, 1);
  assert.equal(normalized.workspaces[0].name.length, 160, "workspace names must be bounded");
  assert.equal(normalized.workspaces[0].tabs.length, WEBUI_WORKSPACE_TAB_LIMIT, "workspace tabs must be bounded");
  assert.equal(normalized.workspaces[0].tabs[0].sessionId, "sess-0", "verified sessionId must be preserved on v1 tab descriptors");
  assert.equal(isLegacyPathOnlyDescriptor(normalized.workspaces[0].tabs[0]), false);
  assert.equal(isLegacyPathOnlyDescriptor(tab("legacy", root, 1)), true, "path-only v1 descriptors must be flagged as legacy");
  assert.deepEqual(normalized.workspaces[0].groups, [{ title: "Group", tabIds: ["tab-0"] }], "groups must only retain unique saved tab ids");

  // Regression: corrupt and future-version workspace files must fail soft on legacy reads,
  // fail strictly on strict reads/mutations, and NEVER be overwritten with an empty fallback.
  await mkdir(path.dirname(corruptFile), { recursive: true });
  await writeFile(corruptFile, "{ malformed", "utf8");
  const warnings = [];
  assert.deepEqual(await readWebuiWorkspaces(corruptFile, { onWarning: (message) => warnings.push(message) }), { version: 1, workspaces: [] });
  assert.equal(warnings.length, 1, "malformed persisted files must fail soft with one warning");
  assert.match(warnings[0], /treating it as empty/i);
  await assert.rejects(
    readWebuiWorkspacesStrict(corruptFile),
    (error) => error?.code === "WORKSPACE_STORE_CORRUPT",
  );
  await assert.rejects(
    saveWebuiWorkspace({ name: "must-not-clobber", tabs: [tab("t1", root)] }, corruptFile),
    (error) => error?.code === "WORKSPACE_STORE_CORRUPT",
    "mutations must never overwrite a malformed workspace file with an empty fallback",
  );
  await assert.rejects(
    deleteWebuiWorkspace("ws-any", corruptFile),
    (error) => error?.code === "WORKSPACE_STORE_CORRUPT",
    "deletes must never overwrite a malformed workspace file",
  );
  assert.equal(await readFile(corruptFile, "utf8"), "{ malformed", "malformed file bytes must remain untouched");

  await mkdir(path.dirname(futureFile), { recursive: true });
  const futureBody = `${JSON.stringify({ version: 2, workspaces: [{ id: "ws-future", name: "Future" }] }, null, 2)}\n`;
  await writeFile(futureFile, futureBody, "utf8");
  const futureInspect = await inspectWebuiWorkspaces(futureFile);
  assert.equal(futureInspect.ok, false);
  assert.equal(futureInspect.errorCode, "WORKSPACE_STORE_UNSUPPORTED_VERSION");
  await assert.rejects(
    saveWebuiWorkspace({ name: "must-not-downgrade", tabs: [tab("t1", root)] }, futureFile),
    (error) => error?.code === "WORKSPACE_STORE_UNSUPPORTED_VERSION",
    "mutations must keep unsupported newer versions intact",
  );
  assert.equal(await readFile(futureFile, "utf8"), futureBody, "future-version file bytes must remain untouched");

  for (let index = 0; index <= WEBUI_WORKSPACE_LIMIT; index += 1) {
    await saveWebuiWorkspace({ name: `workspace-${index}`, tabs: [tab(`saved-${index}`, root, 1, { sessionId: `sid-${index}` })] }, storageFile);
  }
  const afterEviction = await listWebuiWorkspaces(storageFile);
  assert.equal(afterEviction.length, WEBUI_WORKSPACE_LIMIT, "oldest workspace must be evicted at the configured bound");
  assert.equal(afterEviction.some((workspace) => workspace.name === "workspace-0"), false);
  assert.ok(afterEviction.some((workspace) => workspace.name === `workspace-${WEBUI_WORKSPACE_LIMIT}`));

  const overwriteTarget = afterEviction.find((workspace) => workspace.name === "workspace-1");
  await assert.rejects(
    saveWebuiWorkspace({ name: "workspace-1", tabs: [tab("replacement", root)] }, storageFile),
    (error) => error?.code === "WORKSPACE_NAME_CONFLICT",
    "duplicate names must require explicit overwrite",
  );
  const overwritten = await saveWebuiWorkspace({
    name: "workspace-1",
    overwrite: true,
    activeTabId: "replacement",
    groups: [{ title: "Replacement", tabIds: ["replacement"] }],
    tabs: [tab("replacement", root, 1, { sessionId: "sid-replacement" })],
  }, storageFile);
  assert.equal(overwritten.workspace.id, overwriteTarget.id, "overwrite must preserve the saved workspace identity");
  assert.ok(typeof overwritten.v1Digest === "string" && overwritten.v1Digest.length === 64, "save must return canonical v1Digest");
  const stored = await getWebuiWorkspace(overwritten.workspace.id, storageFile);
  assert.equal(stored.activeTabId, "replacement");
  assert.equal(stored.tabs[0].sessionId, "sid-replacement");
  assert.deepEqual(stored.groups, [{ title: "Replacement", tabIds: ["replacement"] }]);
  assert.equal(computeWorkspaceV1Digest(stored), overwritten.v1Digest);

  const verifiedOk = await verifyWebuiWorkspaceSnapshot(storageFile, { id: overwritten.workspace.id, expectedDigest: overwritten.v1Digest });
  assert.equal(verifiedOk.verified, true);
  const verifiedBad = await verifyWebuiWorkspaceSnapshot(storageFile, { id: overwritten.workspace.id, expectedDigest: "0".repeat(64) });
  assert.equal(verifiedBad.verified, false);
  assert.equal(verifiedBad.reason, "digest_mismatch");

  // Non-evicting strict limit mode for coordinated named workspace saves.
  for (let index = 0; index < WEBUI_WORKSPACE_LIMIT; index += 1) {
    await saveWebuiWorkspace({
      name: `strict-${index}`,
      tabs: [tab(`strict-tab-${index}`, root)],
      allowEviction: false,
      strictTabLimit: true,
    }, strictFile);
  }
  await assert.rejects(
    saveWebuiWorkspace({
      name: "strict-overflow",
      tabs: [tab("overflow-tab", root)],
      allowEviction: false,
      strictTabLimit: true,
    }, strictFile),
    (error) => error?.code === "WORKSPACE_LIMIT_REACHED",
    "allowEviction:false must refuse saves past the 20-workspace limit without evicting",
  );
  await assert.rejects(
    saveWebuiWorkspace({
      name: "strict-0",
      overwrite: true,
      tabs: oversizedTabs,
      allowEviction: false,
      strictTabLimit: true,
    }, strictFile),
    (error) => error?.code === "WORKSPACE_V1_OVER_TAB_LIMIT",
    "strictTabLimit:true must refuse silent truncation past 30 tabs",
  );

  const deleted = await deleteWebuiWorkspace(overwritten.workspace.id, storageFile);
  assert.equal(deleted.deletedId, overwritten.workspace.id);
  assert.equal(await getWebuiWorkspace(overwritten.workspace.id, storageFile), null);
  if (process.platform !== "win32") {
    assert.equal((await stat(storageFile)).mode & 0o777, 0o600, "atomic writes must be owner-only");
    assert.equal((await stat(path.dirname(storageFile))).mode & 0o777, 0o700, "storage directories must be owner-only");
  }
  assert.equal((await readWebuiWorkspaces(storageFile)).version, 1, "atomic writes must leave valid JSON behind");

  await Promise.all(Array.from({ length: 8 }, (_, index) => saveWebuiWorkspace({
    name: `concurrent-${index}`,
    tabs: [tab(`concurrent-tab-${index}`, root)],
  }, concurrentFile)));
  const concurrent = await listWebuiWorkspaces(concurrentFile);
  assert.equal(concurrent.length, 8, "serialized writes must retain every concurrent save");
  assert.deepEqual(new Set(concurrent.map((workspace) => workspace.name)), new Set(Array.from({ length: 8 }, (_, index) => `concurrent-${index}`)));
  const concurrentDocument = JSON.parse(await readFile(concurrentFile, "utf8"));
  assert.equal(concurrentDocument.version, 1, "serialized atomic writes must not leave partial JSON");
  const artifacts = await readdir(path.dirname(concurrentFile));
  assert.equal(artifacts.some((name) => name.endsWith(".lock") || name.endsWith(".tmp")), false, "writes must clean lock and temp artifacts");

  console.log("webui-workspaces.test.mjs passed");
} finally {
  await rm(root, { recursive: true, force: true });
}
