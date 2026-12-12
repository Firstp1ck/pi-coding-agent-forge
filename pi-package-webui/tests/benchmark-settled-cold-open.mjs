import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "@playwright/test";
import { startSessionServer } from "./fixtures/settled-session-server.mjs";

async function readRssMb(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return null;
  try {
    const status = await readFile(`/proc/${pid}/status`, "utf8");
    const match = /^VmRSS:\s+(\d+)\s+kB/m.exec(status);
    return match ? +(Number(match[1]) / 1024).toFixed(1) : null;
  } catch {
    return null;
  }
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function makeSessionLines({ id, cwd, turns, toolBytes, firstMarker, finalMarker }) {
  const baseMs = Date.UTC(2026, 4, 1, 10, 0, 0);
  const lines = [{ type: "session", version: 3, id, timestamp: new Date(baseMs).toISOString(), cwd }];
  let parentId = null;
  const toolText = ("const alpha = 42; // sample output line\n".repeat(Math.ceil(toolBytes / 40))).slice(0, toolBytes);
  for (let i = 0; i < turns; i += 1) {
    const tUser = baseMs + i * 60_000;
    const uId = `u-${i}`, a1Id = `a1-${i}`, trId = `tr-${i}`, a2Id = `a2-${i}`;
    lines.push({
      type: "message", id: uId, parentId, timestamp: new Date(tUser).toISOString(),
      message: { role: "user", content: `Turn ${i + 1}: ${i === 0 ? firstMarker : `analyze module ${i}`}.`, timestamp: tUser },
    });
    lines.push({
      type: "message", id: a1Id, parentId: uId, timestamp: new Date(tUser + 5_000).toISOString(),
      message: {
        role: "assistant",
        content: [
          { type: "thinking", thinking: `Checking module ${i} details and edge cases.` },
          { type: "text", text: `Inspecting module ${i}.` },
          { type: "toolCall", id: `tc-${i}`, name: "read", arguments: { path: `src/mod-${i}.mjs` } },
        ],
        api: "openai-responses", provider: "openai", model: "gpt-5",
        usage: { input: 100, output: 50, cacheRead: 0, cacheWrite: 0, totalTokens: 150, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
        stopReason: "toolUse", timestamp: tUser + 5_000,
      },
    });
    lines.push({
      type: "message", id: trId, parentId: a1Id, timestamp: new Date(tUser + 10_000).toISOString(),
      message: { role: "toolResult", toolCallId: `tc-${i}`, toolName: "read", content: [{ type: "text", text: toolText }], isError: false, timestamp: tUser + 10_000 },
    });
    lines.push({
      type: "message", id: a2Id, parentId: trId, timestamp: new Date(tUser + 15_000).toISOString(),
      message: {
        role: "assistant",
        content: [{ type: "text", text: `### Summary for turn ${i + 1}\n\n- Verified \`mod-${i}.mjs\`\n- ${i === turns - 1 ? finalMarker : "No issues found."}\n\n\`\`\`js\nexport const ok_${i} = true;\n\`\`\`` }],
        api: "openai-responses", provider: "openai", model: "gpt-5",
        usage: { input: 200, output: 80, cacheRead: 0, cacheWrite: 0, totalTokens: 280, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
        stopReason: "stop", timestamp: tUser + 15_000,
      },
    });
    parentId = a2Id;
  }
  lines.push({ type: "session_info", id: "info-1", parentId, timestamp: new Date(baseMs + turns * 60_000).toISOString(), name: `Bench ${id}` });
  return lines.map((line) => JSON.stringify(line)).join("\n") + "\n";
}

async function populateRealisticAgentDir(agentDir, extCount = 12, skillCount = 25) {
  const extDir = path.join(agentDir, "extensions");
  const skillDir = path.join(agentDir, "skills");
  await mkdir(extDir, { recursive: true });
  await mkdir(skillDir, { recursive: true });
  for (let i = 0; i < extCount; i += 1) {
    const helpers = Array.from({ length: 40 }, (_, j) =>
      `interface Cfg_${i}_${j} { id: string; count: number; tags: string[]; }\nfunction helper_${i}_${j}(c: Cfg_${i}_${j}): string { return c.id + ":" + c.count + ":" + c.tags.join(","); }`,
    ).join("\n");
    await writeFile(path.join(extDir, `synth-ext-${i}.ts`), `${helpers}\nexport default function ext${i}(pi: any) {\n  pi.registerCommand("synth-cmd-${i}", { description: "Synthetic cmd ${i}", handler: async () => { helper_${i}_0({ id: "a", count: 1, tags: [] }); } });\n}\n`);
  }
  for (let i = 0; i < skillCount; i += 1) {
    const dir = path.join(skillDir, `synth-skill-${i}`);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "SKILL.md"), `---\nname: synth-skill-${i}\ndescription: Synthetic skill ${i}\n---\n# Skill ${i}\n`);
  }
  const localPkg = path.join(agentDir, "local-pkgs", "synth-pkg");
  await mkdir(localPkg, { recursive: true });
  await writeFile(path.join(localPkg, "package.json"), JSON.stringify({ name: "@bench/synth-pkg", version: "1.0.0", pi: { extensions: ["./ext.ts"] } }, null, 2) + "\n");
  await writeFile(path.join(localPkg, "ext.ts"), `export default function synthPkg(pi: any) { pi.registerCommand("synth-pkg-cmd", { description: "pkg", handler: async () => {} }); }\n`);
  await writeFile(path.join(agentDir, "settings.json"), JSON.stringify({ packages: [localPkg] }, null, 2) + "\n");
}

async function runScenario({ label, realisticAgent, useSupervisor, slowStartupMs = 0, turns, toolBytes, samples = 3 }) {
  const sessionList = [];
  const { baseURL, child, close, jsonFetch } = await startSessionServer({
    supervised: useSupervisor,
    startupDelayMs: slowStartupMs,
    async setup({ project, sessions, agent }) {
      if (realisticAgent) await populateRealisticAgentDir(agent);
      for (let s = 0; s < samples; s += 1) {
        const id = `sess-${s}`;
        const firstMarker = `FIRST_MARKER_${s}_START`;
        const finalMarker = `FINAL_MARKER_${s}_END`;
        const filePath = path.join(sessions, `${id}.jsonl`);
        await writeFile(filePath, makeSessionLines({ id, cwd: project, turns, toolBytes, firstMarker, finalMarker }));
        sessionList.push({ id, path: filePath, firstMarker, finalMarker });
      }
    },
  });
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", serviceWorkers: "block" });
    const page = await context.newPage();
    await page.addInitScript(() => {
      localStorage.setItem("pi-webui-shell-preferences-v1", JSON.stringify({ v: 1, desktopLayout: "focused" }));
      localStorage.setItem("pi-webui-session-shelves-v1", JSON.stringify({ v: 1, settled: [], expanded: { inbox: true, working: true, settled: true } }));
      const origFetch = window.fetch.bind(window);
      window.__perfLog = [];
      window.__sseBytes = 0;
      window.fetch = async (input, init) => {
        const url = typeof input === "string" ? input : input.url;
        const method = init?.method || "GET";
        const t0 = performance.now();
        const res = await origFetch(input, init);
        const t1 = performance.now();
        window.__perfLog.push({ end: t1, method, url, status: res.status, dur: +(t1 - t0).toFixed(1) });
        return res;
      };
      const OrigES = window.EventSource;
      window.EventSource = class extends OrigES {
        constructor(url, opts) {
          super(url, opts);
          this.addEventListener("message", (e) => { window.__sseBytes += (e.data?.length || 0); });
        }
      };
    });

    await page.addInitScript(() => localStorage.setItem("pi-webui-layout-choice-made-v1", "1"));
    await page.goto(baseURL);
    await page.locator("[data-saved-session]").first().waitFor({ state: "visible", timeout: 20_000 });
    await delay(250);

    const coldRuns = [];
    for (const sess of sessionList) {
      const prevTabId = await page.evaluate(() => document.querySelector('#tabBar [data-tab-id]:has([aria-selected="true"])')?.dataset?.tabId || "");
      await page.evaluate(() => { window.__perfLog = []; window.__sseBytes = 0; window.__started = performance.now(); });
      const t0 = performance.now();
      await page.locator(`[data-saved-session="${sess.path}"]`).click();

      const expectedFirst = sess.firstMarker;
      const expectedLast = sess.finalMarker;
      await page.waitForFunction(({ first, last, prev }) => {
        const active = document.querySelector('#tabBar [data-tab-id]:has([aria-selected="true"])')?.dataset?.tabId || "";
        if (!active || active === prev) return false;
        const chat = document.getElementById("chat");
        const prompt = document.getElementById("promptInput");
        const text = chat?.textContent || "";
        return Boolean(text.includes(first) && text.includes(last) && prompt && !prompt.disabled);
      }, { first: expectedFirst, last: expectedLast, prev: prevTabId }, { timeout: 25_000 });
      const readyMs = performance.now() - t0;
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const paintedMs = performance.now() - t0;

      const activeTabId = await page.evaluate(() => document.querySelector('#tabBar [data-tab-id]:has([aria-selected="true"])')?.dataset?.tabId || "");
      await page.waitForFunction(tabId => {
        const received = path => window.__perfLog.some(e => {
          const url = new URL(e.url, location.href);
          return e.status === 200 && url.pathname === path && url.searchParams.get("tab") === tabId;
        });
        return received("/api/state") && received("/api/messages") && document.querySelector("#chat")?.getAttribute("aria-busy") === "false";
      }, activeTabId, { timeout: 25_000 });
      const reconciledMs = performance.now() - t0;
      const metrics = await page.evaluate(tabId => {
        const state = window.__perfLog.find(e => {
          const url = new URL(e.url, location.href);
          return url.pathname === "/api/state" && url.searchParams.get("tab") === tabId && e.status === 200;
        });
        const post = window.__perfLog.find((e) => e.method === "POST" && new URL(e.url, location.href).pathname === "/api/tabs/history");
        const msgReqs = window.__perfLog.filter((e) => new URL(e.url, location.href).pathname === "/api/messages").length;
        return { livePiMs: state.end - window.__started, postMs: post?.dur ?? null, sseKb: +(window.__sseBytes / 1024).toFixed(1), msgReqs };
      }, activeTabId);
      coldRuns.push({ readyMs: +readyMs.toFixed(1), paintedMs: +paintedMs.toFixed(1), reconciledMs, ...metrics });
      await delay(150);
    }

    const liveTabIds = await page.evaluate(() => [...document.querySelectorAll("#tabBar [data-tab-id]")].map((el) => el.dataset.tabId));
    const warmRuns = [];
    if (liveTabIds.length >= 2) {
      const targetTabId = liveTabIds.at(-1);
      const otherTabId = liveTabIds[0];
      const targetMarker = sessionList.at(-1).finalMarker;
      for (let w = 0; w < 3; w += 1) {
        await page.locator(`#tabBar [data-tab-id="${otherTabId}"] [role="tab"]`).click();
        await delay(200);
        const t0 = performance.now();
        await page.locator(`#tabBar [data-tab-id="${targetTabId}"] [role="tab"]`).click();
        await page.waitForFunction(({ text, tid }) => {
          const active = document.querySelector('#tabBar [data-tab-id]:has([aria-selected="true"])')?.dataset?.tabId || "";
          if (active !== tid) return false;
          const chat = document.getElementById("chat");
          const loading = document.getElementById("mainOutputLoading");
          return Boolean(chat?.textContent.includes(text) && (!loading || loading.hidden));
        }, { text: targetMarker, tid: targetTabId }, { timeout: 15_000 });
        warmRuns.push(+(performance.now() - t0).toFixed(1));
      }
    }

    const serverRssMb = await readRssMb(child.pid);
    const { json: tabsSnapshot } = await jsonFetch("/api/tabs");
    const piRssMb = await readRssMb(tabsSnapshot?.data?.tabs?.at(-1)?.pid);
    console.log(JSON.stringify({
      scenario: label,
      samples,
      coldMedianReadyMs: +median(coldRuns.map((r) => r.readyMs)).toFixed(1),
      coldMedianPaintedMs: +median(coldRuns.map((r) => r.paintedMs)).toFixed(1),
      coldMedianReconciledMs: +median(coldRuns.map((r) => r.reconciledMs)).toFixed(1),
      coldMedianPostMs: +median(coldRuns.map((r) => r.postMs || 0)).toFixed(1),
      coldMedianLivePiMs: +median(coldRuns.map((r) => r.livePiMs)).toFixed(1),
      coldMedianSseKb: +median(coldRuns.map((r) => r.sseKb)).toFixed(1),
      coldMedianMsgReqs: median(coldRuns.map((r) => r.msgReqs)),
      warmMedianReadyMs: warmRuns.length ? +median(warmRuns).toFixed(1) : null,
      serverRssMb,
      piRssMb,
    }));
  } finally {
    await browser?.close().catch(() => {});
    await close();
  }
}

await runScenario({ label: "real-pi / empty-agent / direct / 40-turns", realisticAgent: false, useSupervisor: false, turns: 40, toolBytes: 4096, samples: 3 });
await runScenario({ label: "real-pi / realistic(12ts+25sk+pkg) / supervised / 40-turns", realisticAgent: true, useSupervisor: true, turns: 40, toolBytes: 4096, samples: 3 });
await runScenario({ label: "real-pi / realistic(12ts+25sk+pkg) / supervised / 120-turns(2MB)", realisticAgent: true, useSupervisor: true, turns: 120, toolBytes: 12000, samples: 3 });
await runScenario({ label: "real-pi / slow-boot(+2000ms) / supervised / 40-turns", realisticAgent: true, useSupervisor: true, slowStartupMs: 2000, turns: 40, toolBytes: 4096, samples: 3 });
