import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { referenceListSessionHistory } from "./fixtures/reference-session-history.mjs";
import { createSessionHistory } from "../lib/server/session-history.mjs";
import { sessionFileRevision } from "../lib/server/session-history-scanner.mjs";

async function runScenario(label, { root, customDir }) {
  await delay(40); // Let newly written files age past the racy-clean window for warm benchmarking.

  const baseTimes = [];
  let baseline;
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    baseline = await referenceListSessionHistory({ root, customDir });
    baseTimes.push(performance.now() - t0);
  }

  // The benchmark fixtures all include user text. Pi's own list omits WebUI action metadata.
  for (const entry of baseline) {
    entry.hasMessages = true;
    entry.revision = sessionFileRevision(await stat(entry.path, { bigint: true }));
  }
  const history = createSessionHistory({ root, customDir, findOpen: () => null, resume: () => null });
  const tCold0 = performance.now();
  const cold = await history.list();
  const coldMs = performance.now() - tCold0;

  assert.deepEqual(cold, baseline, `${label}: cold output must match SessionManager.listAll baseline`);

  const warmTimes = [];
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    const warm = await history.list();
    warmTimes.push(performance.now() - t0);
    if (i === 0) assert.deepEqual(warm, baseline, `${label}: warm output must match baseline`);
  }

  const median = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };

  const baseMed = median(baseTimes);
  const warmMed = median(warmTimes);
  console.log(
    JSON.stringify({
      scenario: label,
      sessions: cold.length,
      baselineMedianMs: Number(baseMed.toFixed(2)),
      coldMs: Number(coldMs.toFixed(2)),
      warmMedianMs: Number(warmMed.toFixed(2)),
      coldSpeedup: `${(baseMed / coldMs).toFixed(1)}x`,
      warmSpeedup: `${(baseMed / warmMed).toFixed(1)}x`,
    }),
  );
}

const workDir = await mkdtemp(path.join(tmpdir(), "webui-history-bench-"));
const originalAgentDir = process.env.PI_CODING_AGENT_DIR;
try {
  // Scenario 1: Flat customDir matching persistent-threads.spec.mjs (251 sessions, 125 MiB tool output)
  const flatDir = path.join(workDir, "flat");
  await mkdir(flatDir);
  const plainPayload = "x".repeat(512 * 1024);
  for (let i = 0; i < 250; i++) {
    const timestamp = new Date(Date.UTC(2026, 2, 1, 0, i)).toISOString();
    const entries = [
      { type: "session", version: 3, id: `item-${i}`, timestamp, cwd: flatDir },
      { type: "message", id: "u", parentId: null, timestamp, message: { role: "user", content: `Project ${i}` } },
      { type: "message", id: "t", parentId: "u", timestamp, message: { role: "toolResult", content: [{ type: "text", text: plainPayload }] } },
      { type: "session_info", name: `Review ${i}`, id: "s", parentId: "t", timestamp },
    ];
    await writeFile(path.join(flatDir, `${i}.jsonl`), `${entries.map((item) => JSON.stringify(item)).join("\n")}\n`);
  }
  await writeFile(
    path.join(flatDir, "seed.jsonl"),
    [
      { type: "session", version: 3, id: "seed", timestamp: "2026-01-01T00:00:00.000Z", cwd: flatDir },
      { type: "message", id: "u0", parentId: null, timestamp: "2026-01-01T00:00:00.000Z", message: { role: "user", content: "Seed thread", timestamp: Date.parse("2026-01-01T00:00:00.000Z") } },
    ].map((item) => JSON.stringify(item)).join("\n") + "\n",
  );
  await runScenario("flat-251-125MiB-plain", { root: flatDir, customDir: flatDir });

  // Scenario 2: Default per-project directories with quote-dense ANSI tool outputs + large assistant blocks
  const agentDir = path.join(workDir, "agent");
  const sessionsRoot = path.join(agentDir, "sessions");
  await mkdir(sessionsRoot, { recursive: true });
  process.env.PI_CODING_AGENT_DIR = agentDir;

  const codeLine = 'const user = "alice"; console.log("\\u001b[32massistant session_info\\u001b[0m");\n';
  const densePayload = codeLine.repeat(Math.ceil((512 * 1024) / codeLine.length)).slice(0, 512 * 1024);
  const thinkingBlock = 'Analyzing "edge" cases and \\"escaped\\" strings.\n'.repeat(300);

  for (let p = 0; p < 5; p++) {
    const projectDir = path.join(sessionsRoot, `--project-${p}--`);
    await mkdir(projectDir);
    for (let j = 0; j < 50; j++) {
      const i = p * 50 + j;
      const baseMs = Date.UTC(2026, 3, 1, 0, i);
      const timestamp = new Date(baseMs).toISOString();
      const entries = [
        { type: "session", version: 3, id: `proj-${i}`, timestamp, cwd: projectDir },
        { type: "message", id: "u1", parentId: null, timestamp, message: { role: "user", content: `Task ${i}`, timestamp: baseMs } },
        { type: "message", id: "a1", parentId: "u1", timestamp, message: { role: "assistant", content: [{ type: "thinking", thinking: thinkingBlock }, { type: "text", text: "Working" }], timestamp: baseMs + 10_000 } },
        { type: "message", id: "t1", parentId: "a1", timestamp, message: { role: "toolResult", content: [{ type: "text", text: densePayload }], timestamp: baseMs + 20_000 } },
        { type: "message", id: "a2", parentId: "t1", timestamp, message: { role: "assistant", content: [{ type: "text", text: "Done" }], timestamp: baseMs + 30_000 } },
        ...(i % 3 === 0 ? [{ type: "session_info", name: `Named ${i}`, id: "s", parentId: "a2", timestamp }] : []),
      ];
      await writeFile(path.join(projectDir, `session-${String(i).padStart(3, "0")}.jsonl`), `${entries.map((item) => JSON.stringify(item)).join("\n")}\n`);
    }
  }
  await runScenario("per-project-250-128MiB-dense-quotes", { root: sessionsRoot, customDir: undefined });
} finally {
  if (originalAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = originalAgentDir;
  await rm(workDir, { recursive: true, force: true });
}
