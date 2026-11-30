import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir, homedir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { newsPreview } from "../omp-render.ts";
import { installFetch, responseFor, cve } from "./fixtures.mjs";

// Resolve package storage only after replacing the caller's paths with owned test state.
const testRoot = mkdtempSync(join(tmpdir(), "tech-news-tests-"));
process.env.HOME = join(testRoot, "home");
process.env.PI_CODING_AGENT_DIR = join(testRoot, "agent");
for (const kind of ["CONFIG", "CACHE", "DATA", "STATE"]) process.env[`XDG_${kind}_HOME`] = join(testRoot, kind.toLowerCase());
for (const dir of [process.env.HOME, process.env.PI_CODING_AGENT_DIR]) mkdirSync(dir, { recursive: true });
const { default: extension } = await import("../core.ts");
test.after(() => rmSync(testRoot, { recursive: true, force: true }));

const envKeys = ["DAILY_DEV_TOKEN", "DAILY_DEV_COOKIE", "DAILY_DEV_AUTHORIZATION", "X_BEARER_TOKEN", "REDDIT_SESSION", "TOKEN_V2", "NITTER_BASE_URL", "NITTER_ACCOUNTS"];
const envFile = join(process.env.PI_CODING_AGENT_DIR, ".env");
const notes = join(homedir(), ".pi/NEWS");
const context = () => ({ ui: { setStatus() {}, setWidget() {}, notify() {} } });
const theme = { fg: (_key, value) => value, bold: (value) => value };
function host() {
  const tools = new Map(), commands = new Map(), messages = [];
  const api = { registerTool: tool => tools.set(tool.name, tool), registerCommand: (name, cmd) => commands.set(name, cmd),
    registerMessageRenderer: (_name, render) => { api.render = render; }, sendMessage: message => messages.push(message) };
  extension(api, text => text);
  return { api, tools, commands, messages, feed: (params, signal) => tools.get("news_feed").execute("fixture", params, signal, undefined, context()),
    security: (params = {}, signal) => tools.get("news_sec").execute("fixture", params, signal, undefined, context()) };
}
function clear() {
  for (const key of envKeys) delete process.env[key];
  mkdirSync(dirname(envFile), { recursive: true });
  writeFileSync(envFile, "");
}

test("public surface and exact independently specified saved Markdown; render has no write side effect", async () => {
  clear(); installFetch(); const h = host();
  assert.deepEqual([...h.tools.keys()], ["news_feed", "news_sec"]);
  assert.deepEqual([...h.commands.keys()], ["news-setup", "news", "news-save", "news-sec", "news-sec-save"]);
  const result = await h.feed({ source: "socket", limit: 1 });
  const expected = readFileSync(new URL("./socket.md", import.meta.url), "utf8");
  assert.equal(readFileSync(result.details.savedPath, "utf8"), expected);
  assert.ok(result.details.savedPath.startsWith(join(notes, "GENERAL/")));
  assert.equal(result.content[0].text, `${expected.trimEnd()}\n\nSaved: ${result.details.savedPath}`);
  const start = readdirSync(join(notes, "GENERAL")).length;
  await h.commands.get("news").handler("socket 1", context());
  for (let n = 0; n < 3; n++) h.api.render(h.messages.at(-1), { expanded: n > 0 }, theme);
  assert.equal(readdirSync(join(notes, "GENERAL")).length, start);
});

for (const source of ["hackernews", "socket", "dailydev", "reddit", "twitter"]) {
  for (const mode of ["success", "empty", "malformed", "timeout"]) {
    test(`${source}: ${mode} through the public tool`, async () => {
      clear(); process.env.X_BEARER_TOKEN = "synthetic-token";
      const requests = installFetch((url, init) => {
        if (mode === "malformed") return "{invalid json";
        if (mode === "timeout") throw new DOMException("Synthetic deadline", "TimeoutError");
        if (mode === "empty") {
          if (url.includes("hacker-news")) return [];
          if (url.includes("nitter.net")) return "<rss><channel></channel></rss>";
          return {};
        }
        return responseFor(url, init);
      });
      const run = () => host().feed({ source, limit: 2, subreddits: ["rust"], twitterAccounts: ["fixture"] });
      // An empty official X response is authoritative; malformed X falls back to Nitter.
      if (mode === "timeout" || mode === "malformed") await assert.rejects(run);
      else {
        const result = await run();
        assert.equal(result.details.entries.length > 0, mode === "success");
      }
      assert.ok(requests.length > 0 && requests.length < 10);
      assert.ok(requests.every(r => new URL(r.url).protocol === "https:"));
      if (source === "hackernews") assert.ok(requests.every(r => !/item\/(1\d\d)/.test(r.url)), "feed must not crawl comment children");
    });
  }
}

test("limits, feed selection, subreddit/account normalization and aggregate partial failures", async () => {
  clear(); const requests = installFetch((url, init) => {
    if (url.includes("socket.dev")) throw new Error("Synthetic Socket failure");
    return responseFor(url, init);
  });
  const result = await host().feed({ source: "all", limit: 10, feed: "new", subreddits: ["r/rust", "RUST", "bad/escape", "go"], twitterAccounts: ["@fixture", "FIXTURE", "bad/escape"] });
  assert.equal(result.details.entries.length, 6);
  assert.deepEqual([...new Set(result.details.entries.map(e => e.source))], ["hackernews", "dailydev", "reddit", "twitter"]);
  assert.deepEqual(result.details.subreddits, ["rust", "go"]);
  assert.deepEqual(result.details.twitterAccounts, ["fixture"]);
  assert.ok(requests.some(r => r.url.endsWith("/newstories.json")));
  assert.equal(requests.filter(r => r.url.includes("nitter.net")).length, 1);
  const hn = await host().feed({ source: "hackernews", limit: 10000 });
  assert.equal(hn.details.limit, 50);
});

test("daily.dev credential precedence, REST/recent, anonymous/recent and upvoted transports", async () => {
  clear(); writeFileSync(envFile, 'DAILY_DEV_TOKEN="synthetic-file-token"\n');
  let requests = installFetch();
  await host().feed({ source: "dailydev", dailyDevRank: "recent" });
  assert.ok(requests[0].url.includes("/public/v1/feeds/popular"));
  assert.equal(requests[0].init.headers.authorization, "Bearer synthetic-file-token");
  process.env.DAILY_DEV_TOKEN = "synthetic-process-token";
  requests = installFetch(); await host().feed({ source: "dailydev", dailyDevRank: "recent" });
  assert.equal(requests[0].init.headers.authorization, "Bearer synthetic-process-token");
  process.env.DAILY_DEV_COOKIE = "synthetic-cookie"; process.env.DAILY_DEV_AUTHORIZATION = "synthetic-auth";
  requests = installFetch(); await host().feed({ source: "dailydev", dailyDevRank: "recent" });
  assert.equal(requests[0].url, "https://api.daily.dev/graphql");
  assert.equal(requests[0].init.headers.cookie, "synthetic-cookie");
  assert.equal(requests[0].init.headers.authorization, "Bearer synthetic-auth");
  assert.ok(JSON.parse(requests[0].init.body).query.includes("ranking: TIME"));
  clear(); requests = installFetch(); await host().feed({ source: "dailydev", dailyDevRank: "recent" });
  assert.ok(JSON.parse(requests[0].init.body).query.includes("latest(params:"));
  requests = installFetch(); await host().feed({ source: "dailydev" });
  assert.equal(JSON.parse(requests[0].init.body).variables.first, 10);
  assert.ok(JSON.parse(requests[0].init.body).query.includes("period: 7"));
});

for (const mode of ["empty", "malformed", "timeout"]) {
  for (const auth of ["rest", "session", "anonymous"]) test(`daily.dev ${auth}: ${mode}`, async () => {
    clear();
    if (auth === "rest") process.env.DAILY_DEV_TOKEN = "synthetic-only";
    if (auth === "session") process.env.DAILY_DEV_COOKIE = "synthetic-only";
    installFetch(() => { if (mode === "timeout") throw new DOMException("Synthetic deadline", "TimeoutError"); return mode === "empty" ? {} : "{broken"; });
    const run = () => host().feed({ source: "dailydev", dailyDevRank: "recent" });
    if (mode === "empty") assert.equal((await run()).details.entries.length, 0);
    else await assert.rejects(run);
  });
}

test("Reddit cookies, per-community partial failure and X ranking/explicit query/fallback", async () => {
  clear(); process.env.REDDIT_SESSION = "synthetic-session"; process.env.TOKEN_V2 = "synthetic-v2";
  let requests = installFetch((url, init) => { if (url.includes("/r/go/")) throw new Error("Synthetic failed community"); return responseFor(url, init); });
  const r = await host().feed({ source: "reddit", subreddits: ["rust", "go"], redditSort: "rising" });
  assert.equal(r.details.entries.length, 1);
  assert.equal(requests[0].init.headers.cookie, "reddit_session=synthetic-session; token_v2=synthetic-v2");
  assert.ok(requests[0].url.includes("/r/rust/rising.json"));
  process.env.X_BEARER_TOKEN = "synthetic-bearer"; requests = installFetch();
  let x = await host().feed({ source: "twitter", limit: 1, twitterQuery: "from:fixture -is:retweet" });
  assert.equal(x.details.entries[0].id, "high");
  assert.equal(new URL(requests[0].url).searchParams.get("query"), "from:fixture -is:retweet");
  assert.equal(requests[0].init.headers.authorization, "Bearer synthetic-bearer");
  x = await host().feed({ source: "twitter", limit: 1, twitterRank: "recent" });
  assert.equal(x.details.entries[0].id, "low");
  requests = installFetch((url, init) => { if (url.includes("api.x.com") || url.includes("/failed/rss")) throw new Error("Synthetic source unavailable"); return responseFor(url, init); });
  x = await host().feed({ source: "twitter", twitterAccounts: ["failed", "fixture"] });
  assert.equal(x.details.entries.length, 1);
  assert.equal(x.details.entries[0].url, "https://x.com/fixture/status/1");
  assert.match(x.details.entries[0].summary, /X API fallback: Synthetic source unavailable/);
});

for (const mode of ["success", "empty", "malformed", "timeout"]) test(`Nitter without X credentials: ${mode}`, async () => {
  clear(); installFetch((url, init) => {
    if (mode === "timeout") throw new DOMException("Synthetic deadline", "TimeoutError");
    if (mode === "empty") return "<rss><channel></channel></rss>";
    if (mode === "malformed") return "{broken";
    return responseFor(url, init);
  });
  const run = () => host().feed({ source: "twitter", twitterAccounts: ["fixture"] });
  if (mode === "success") assert.equal((await run()).details.entries[0].url, "https://x.com/fixture/status/1");
  else await assert.rejects(run, /Nitter fallback failed/);
});

test("independent security interpretation, deduplication, rejected states and exact Markdown", async () => {
  clear(); const requests = installFetch();
  const result = await host().security({ limit: 2 });
  assert.equal(result.details.entries.length, 1);
  const e = result.details.entries[0];
  assert.equal(e.cve, cve); assert.equal(e.cvss, 8.1); assert.equal(e.epss, 0.42); assert.equal(e.fixed, true); assert.equal(e.status, "PUBLISHED");
  assert.deepEqual(e.sources, ["cisa-kev", "cve-org", "epss", "github-advisory", "nvd", "osv"]);
  assert.equal(e.sourceCount, 6);
  assert.deepEqual(e.affected, ["fixture widget 1.0", "Fixture Widget", "npm/widget <2", cve]);
  assert.equal(readFileSync(result.details.savedPath, "utf8"), readFileSync(new URL("./security.md", import.meta.url), "utf8"));
  assert.ok(result.details.savedPath.startsWith(join(notes, "SECURITY/")));
  assert.equal(requests.length, 9);
});

for (const domain of ["www.cisa.gov", "api.github.com", "api.first.org", "api.osv.dev", "cveawg.mitre.org"]) {
  for (const mode of ["empty", "malformed", "timeout"]) test(`security enrichment ${domain}: ${mode} retains independent NVD evidence`, async () => {
    clear(); installFetch((url, init) => {
      if (new URL(url).hostname !== domain) return responseFor(url, init);
      if (mode === "timeout") throw new DOMException("Synthetic deadline", "TimeoutError");
      return mode === "malformed" ? "{invalid" : domain === "api.github.com" ? [] : {};
    });
    const result = await host().security();
    assert.ok(result.details.entries.some(e => e.cve === cve && e.sources.includes("nvd")));
  });
}

test("NVD failure and existing nonempty fallback formatter failure stay visible; empty fallback stays empty", async () => {
  clear(); installFetch(() => { throw new DOMException("Synthetic deadline", "TimeoutError"); });
  await assert.rejects(() => host().security(), /Synthetic deadline/);
  installFetch((url, init) => url.includes("services.nvd") ? {} : responseFor(url, init));
  // Baseline 0.2.2 also fails when its fallback returns non-CVE entries.
  await assert.rejects(() => host().security({ limit: 3 }), /join/);
  installFetch(() => ({})); assert.equal((await host().security()).details.entries.length, 0);
  installFetch(() => "{broken"); await assert.rejects(() => host().security());
});

test("repeat save requests still write, suppress repeated display and never save synthetic secrets", async () => {
  clear(); installFetch(); const h = host();
  const times = ["2026-11-28T00:00:01Z", "2026-11-28T00:00:02Z"];
  const OriginalDate = Date;
  try {
    for (const at of times) {
      globalThis.Date = class extends OriginalDate { constructor(...args) { super(...(args.length ? args : [at])); } static now() { return new OriginalDate(at).getTime(); } };
      await h.commands.get("news-save").handler("socket 1", context());
    }
  } finally { globalThis.Date = OriginalDate; }
  assert.equal(h.messages.length, 1);
  for (const time of ["01", "02"]) assert.equal(readFileSync(join(notes, `GENERAL/2026-11-28T00-00-${time}-000Z-socket-top-1.md`), "utf8"), readFileSync(new URL("./socket.md", import.meta.url), "utf8"));
});

test("native previews retain all source/evidence labels and expand byte-exact tool text", () => {
  const text = Array.from({ length: 30 }, (_, n) => `line ${n}`).join("\n");
  const details = { entries: ["hackernews", "socket", "dailydev", "reddit", "twitter", "vuln"].map(source => ({ source, title: "Fixture", sources: source === "vuln" ? ["nvd", "cisa-kev"] : undefined })) };
  const collapsed = newsPreview(text, details, false);
  for (const label of ["Hacker News", "Socket.dev Blog", "daily.dev", "Reddit", "Twitter/X", "CVE Intelligence", "nvd", "cisa-kev"]) assert.ok(collapsed.includes(label));
  assert.match(newsPreview(text, { entries: [{ source: "vuln", cve: "CVE-2026-11111", severity: "HIGH", title: "Independent fixture" }] }, false), /CVE-2026-11111 \(HIGH\) — Independent fixture/);
  assert.equal(newsPreview(text, details, true), text);
});

for (const [choices, answers] of [
  [["daily.dev", "Enter API token"], ["synthetic-daily-token"]],
  [["daily.dev", "Enter session headers"], ["synthetic-cookie", "synthetic-authorization"]],
  [["Reddit cookies", "Enter cookies"], ["synthetic-session", "synthetic-token-v2"]],
  [["Twitter/X + Nitter", "Enter X Bearer Token"], ["synthetic-x-token"]],
  [["Twitter/X + Nitter", "Configure Nitter fallback"], ["https://nitter.invalid", "fixture-account"]],
]) {
  test(`${choices.join(" / ")} setup checks cancellation at the settings commit after the final answer settles`, async () => {
    clear();
    const controller = new AbortController(), ctx = context();
    ctx.signal = controller.signal;
    ctx.ui.select = async () => choices.shift();
    ctx.ui.input = async () => {
      const value = answers.shift();
      if (!answers.length) controller.abort(new DOMException("Fixture transition", "AbortError"));
      return value;
    };
    await assert.rejects(host().commands.get("news-setup").handler("", ctx), /Fixture transition/);
    assert.equal(readFileSync(envFile, "utf8"), "");
    for (const key of envKeys) assert.equal(process.env[key], undefined, key);
  });
}

test("native dialog Escape and every actual lifecycle boundary reject settled stale answers", async () => {
  const file = fileURLToPath(new URL("../omp.ts", import.meta.url));
  const copy = join(dirname(file), `.omp-test-${process.pid}.ts`);
  const { unlinkSync } = await import("node:fs");
  writeFileSync(copy, readFileSync(file, "utf8").replace('import { jsx } from "@oh-my-pi/pi-tui";', 'const jsx = (_tag, props) => props;'));
  try {
    const native = (await import(pathToFileURL(copy))).default;
    for (const event of ["escape", "session_start", "session_switch", "session_branch", "session_tree", "session_clear", "session_shutdown"]) {
      clear(); const commands = new Map(), events = new Map(); let resolve, signal, count = 0;
      native({ on: (name, fn) => events.set(name, fn), registerTool() {}, registerMessageRenderer() {}, registerCommand: (name, cmd) => commands.set(name, cmd) });
      const ctx = context();
      ctx.ui.select = async (_title, _options, opts) => { count++; signal = opts.signal; return new Promise(done => { resolve = done; }); };
      const run = commands.get("news-setup").handler("", ctx);
      if (event !== "escape") events.get(event)();
      resolve(event === "escape" ? undefined : "daily.dev");
      await run;
      assert.equal(count, 1); assert.equal(readFileSync(envFile, "utf8"), "");
      assert.equal(signal.aborted, event !== "escape");
    }
    // Cancelling an optional second credential must not save the first answer.
    clear(); const commands = new Map(); let inputs = 0;
    native({ on() {}, registerTool() {}, registerMessageRenderer() {}, registerCommand: (name, cmd) => commands.set(name, cmd) });
    const ctx = context(); let selects = 0;
    ctx.ui.select = async () => ++selects === 1 ? "Reddit cookies" : "Enter cookies";
    ctx.ui.input = async (_title, _placeholder, opts) => { assert.equal(opts.secret, true); return ++inputs === 1 ? "synthetic-only" : undefined; };
    await commands.get("news-setup").handler("", ctx);
    assert.equal(inputs, 2); assert.equal(readFileSync(envFile, "utf8"), "");
    for (const [choices, inputCount] of [
      [["daily.dev", "Enter API token"], 1],
      [["daily.dev", "Enter session headers"], 2],
      [["Twitter/X + Nitter", "Enter X Bearer Token"], 1],
      [["Twitter/X + Nitter", "Configure Nitter fallback"], 2],
    ]) {
      clear(); const registered = new Map(), events = new Map(); let n = 0;
      native({ on: (name, fn) => events.set(name, fn), registerTool() {}, registerMessageRenderer() {}, registerCommand: (name, cmd) => registered.set(name, cmd) });
      const context = { ui: { notify() {}, select: async () => choices.shift(), input: async (_title, _placeholder, opts) => {
        if (++n === inputCount) events.get("session_tree")();
        assert.equal(typeof opts.signal.aborted, "boolean");
        return "synthetic-stale-answer";
      } } };
      await registered.get("news-setup").handler("", context);
      assert.equal(n, inputCount); assert.equal(readFileSync(envFile, "utf8"), "");
    }
    clear(); installFetch();
    const commandsWithNotice = new Map(), timers = [], notices = [], order = [];
    native({ on() {}, sendMessage() {}, registerTool() {}, registerMessageRenderer() {}, registerCommand: (name, cmd) => commandsWithNotice.set(name, cmd) });
    await commandsWithNotice.get("news-save").handler("socket 1", { setTimeout: fn => timers.push(fn), ui: {
      setStatus(_key, value) { if (value === undefined) order.push("status cleared"); },
      setWidget(_key, value) { if (value === undefined) order.push("widget cleared"); },
      notify(message, level) { notices.push([message, level]); order.push("notice"); },
    } });
    assert.equal(notices.length, 0); assert.equal(timers.length, 1);
    timers[0]();
    assert.deepEqual(order, ["status cleared", "widget cleared", "notice"]);
    assert.equal(notices[0][1], "info"); assert.match(notices[0][0], /^News saved to /);
  } finally { unlinkSync(copy); }
});
