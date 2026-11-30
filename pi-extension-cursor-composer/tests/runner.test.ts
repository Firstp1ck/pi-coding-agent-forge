import assert from "node:assert/strict";
import test from "node:test";
import * as ai from "@earendil-works/pi-ai";
import { DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES, formatSize, truncateHead } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCursorComposerExtension } from "../core.ts";
import { serializeProviderContextWithMetadata } from "../context.ts";

function fixture() {
  const commands = new Map<string, any>(); let tool: any;
  createCursorComposerExtension({ ...ai, DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES, formatSize, truncateHead, Text, serializeProviderContextWithMetadata })({
    registerProvider() {}, on() {}, registerMessageRenderer() {}, registerCommand(name: string, command: any) { commands.set(name, command); }, registerTool(value: any) { tool = value; },
  } as any);
  return { commands, tool };
}

test("default delegated tool refuses without an interactive confirmation boundary", async () => {
  process.env.CURSOR_API_KEY = "unit-synthetic-key";
  delete process.env.CURSOR_COMPOSER_REQUIRE_CONFIRMATION;
  const { tool } = fixture();
  await assert.rejects(tool.execute("refuse", { prompt: "Explicit Cursor request" }, undefined, undefined, { cwd: process.cwd(), hasUI: false }), /requires interactive confirmation/);
});

test("declined delegation and outside-workspace paths refuse before SDK import", async () => {
  process.env.CURSOR_API_KEY = "unit-synthetic-key";
  const { tool, commands } = fixture();
  const ctx = { cwd: process.cwd(), hasUI: true, ui: { confirm: async () => false } };
  await assert.rejects(tool.execute("decline", { prompt: "Explicit Cursor request" }, undefined, undefined, ctx), /cancelled by user/);
  for (const workspaceSubdir of ["..", "/absolute-outside"]) {
    await assert.rejects(tool.execute("path", { prompt: "Explicit Cursor request", workspaceSubdir }, undefined, undefined, ctx), /must (be relative|stay inside)/);
  }
  await assert.rejects(commands.get("cursor-composer").handler("--cwd=../outside request", ctx), /must stay inside/);
});

test("auth resolution keeps environment, workspace, then Pi-global precedence without printing values", async () => {
  const directory = mkdtempSync(join(tmpdir(), "cursor-auth-"));
  const originalHome = process.env.HOME;
  process.env.HOME = join(directory, "home");
  try {
  const global = join(process.env.HOME!, ".pi/agent/.env");
  mkdirSync(join(process.env.HOME!, ".pi/agent"), { recursive: true });
  writeFileSync(global, 'CURSOR_API_KEY="global-synthetic-value"\n');
  const notices: string[] = [];
  const ctx = { cwd: directory, ui: { notify: (message: string) => notices.push(message) } };
  const { commands } = fixture();
  const status = () => commands.get("cursor-composer-status").handler("", ctx);
  process.env.CURSOR_API_KEY = "environment-synthetic-value";
  await status(); assert.match(notices.at(-1)!, /configured via environment/);
  delete process.env.CURSOR_API_KEY;
  writeFileSync(join(directory, ".env"), 'CURSOR_API_KEY="workspace-synthetic-value"\n');
  await status(); assert.match(notices.at(-1)!, /configured via workspace \.env/);
  writeFileSync(join(directory, ".env"), "# no workspace key\n");
  await status(); assert.match(notices.at(-1)!, /configured via Pi global \.env/);
  assert.doesNotMatch(notices.join("\n"), /global-synthetic-value|workspace-synthetic-value|environment-synthetic-value/);
  } finally { process.env.HOME = originalHome; }
});
