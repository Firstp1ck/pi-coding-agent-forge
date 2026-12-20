import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { run } from "./archive.mjs";

const source = "example/forge";
const destination = "example/private-stats";
const target = {
  full_name: destination, private: true, visibility: "private", id: 42, default_branch: "stats",
};
const day = "2026-01-09";
const file = `/repos/${destination}/contents/snapshots/${day}.json`;
const sample = { timestamp: "2026-01-08T00:00:00Z", count: 10, uniques: 7 };
const week = Array.from({ length: 7 }, (_, i) => ({ day: `2026-01-0${i + 2}`, downloads: i }));
const missing = () => Response.json({ message: "private error" }, { status: 404 });

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "forge-analytics-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const name of ["one", "two", "private"]) {
    const dir = join(root, "folder-" + name);
    mkdirSync(dir);
    writeFileSync(join(dir, "package.json"), JSON.stringify({
      name: "@firstpick/" + name, private: name === "private",
    }));
  }
  const env = {
    GITHUB_REPOSITORY: source, GITHUB_REPOSITORY_ID: "41",
    ANALYTICS_REPOSITORY: destination,
    ANALYTICS_READ_TOKEN: "read-fixture", ANALYTICS_WRITE_TOKEN: "write-fixture",
  };
  const calls = [];
  const logs = [];
  const writes = [];
  const files = new Map();
  const fetcher = async (input, options) => {
    const url = new URL(input);
    const path = url.pathname;
    calls.push({ url, ...options });
    const override = state.override?.(path, options);
    if (override) return override;
    if (path === `/repos/${destination}`) return Response.json(target);
    if (path.startsWith(`/repos/${destination}/contents/`)) {
      if (options.method === "GET") return files.has(path) ? Response.json(files.get(path)) : missing();
      const body = JSON.parse(options.body);
      if (body.sha !== files.get(path)?.sha) return Response.json({}, { status: 409 });
      const snapshot = JSON.parse(Buffer.from(body.content, "base64"));
      writes.push({ path, body, snapshot });
      const sha = "blob-" + writes.length;
      files.set(path, { content: body.content, sha, type: "file", encoding: "base64" });
      return Response.json({ commit: { sha: "new-commit" } });
    }
    if (path === "/repos/example/forge") return Response.json({ stargazers_count: 18, forks_count: 2 });
    if (path.endsWith("/traffic/views")) return Response.json({ count: 20, uniques: 9, views: [sample] });
    if (path.endsWith("/traffic/clones")) return Response.json({ count: 10, uniques: 7, clones: [sample] });
    if (path.endsWith("/traffic/popular/referrers")) {
      return Response.json([{ referrer: "private-referrer", count: 8, uniques: 2 }]);
    }
    if (path.endsWith("/traffic/popular/paths")) return Response.json([{ path: "/docs", count: 3, uniques: 1 }]);
    if (path === "/search/repositories") {
      const items = [{ full_name: "example/other" }];
      if (url.searchParams.get("q") === "pi coding agent") items.push({ full_name: "Example/Forge" });
      return Response.json({ items, total_count: items.length, incomplete_results: false });
    }
    if (path.startsWith("/downloads/range/last-week/")) {
      return Response.json({ package: path.split("last-week/")[1], downloads: week });
    }
    return missing();
  };
  const state = {
    root, env, calls, writes, logs, files,
    execute: (now = day + "T10:37:00Z") =>
      run({ root, env, now: new Date(now), fetcher, npmFetcher: fetcher, log: message => logs.push(message) }),
  };
  return state;
}

test("stores traffic, repository totals, ranks and daily downloads only in the private archive", async t => {
  const f = fixture(t);
  assert.equal(await f.execute(), 0);
  assert.deepEqual(f.logs, []);
  assert.equal(f.writes.length, 1);
  const { path, body, snapshot } = f.writes[0];
  assert.equal(path, file);
  assert.equal(body.branch, "stats");
  assert.equal(body.sha, undefined);
  assert.equal(snapshot.source, source);
  assert.equal(snapshot.date, day);
  const r = snapshot.records;
  assert.deepEqual(r.repository.value, { stars: 18, forks: 2 });
  assert.deepEqual(r.views.value, { count: 20, uniques: 9, days: [sample] });
  assert.deepEqual(r.clones.value.days, [sample]);
  assert.deepEqual(r.referrers.value, [{ referrer: "private-referrer", count: 8, uniques: 2 }]);
  assert.deepEqual(r.paths.value, [{ path: "/docs", count: 3, uniques: 1 }]);
  assert.deepEqual(r["search:pi coding agent"].value, { position: 2, checked: 2, total: 2 });
  for (const term of ["extensions", "skills", "web ui", "webui"]) {
    assert.equal(r["search:pi coding agent " + term].value.position, null);
  }
  assert.deepEqual(r["npm:@firstpick/one"].value, week);
  assert.deepEqual(r["npm:@firstpick/two"].value, week);
  assert.equal(r["npm:@firstpick/private"], undefined);

  for (const { url, headers, method, redirect, signal } of f.calls) {
    assert.equal(redirect, "error");
    assert.ok(signal instanceof AbortSignal);
    if (url.origin === "https://api.npmjs.org") {
      assert.equal(headers.Authorization, undefined);
      assert.equal(method, "GET");
    } else {
      assert.equal(url.origin, "https://api.github.com");
      const archive = url.pathname.startsWith("/repos/" + destination);
      assert.equal(headers.Authorization, archive ? "Bearer write-fixture" : "Bearer read-fixture");
      if (method === "PUT") assert.equal(url.pathname, file);
      if (url.pathname === file && method === "GET") assert.equal(url.searchParams.get("ref"), "stats");
      if (url.pathname === "/search/repositories") assert.equal(url.searchParams.get("per_page"), "100");
    }
  }
});

test("rejects missing, unsafe or shared configuration before any request", async t => {
  for (const change of [
    { ANALYTICS_REPOSITORY: "" }, { ANALYTICS_REPOSITORY: source.toUpperCase() },
    { ANALYTICS_REPOSITORY: "other/../forge" }, { ANALYTICS_WRITE_TOKEN: "read-fixture" },
    { ANALYTICS_READ_TOKEN: "" }, { GITHUB_REPOSITORY_ID: "" },
  ]) {
    const f = fixture(t);
    Object.assign(f.env, change);
    assert.equal(await f.execute(), 1);
    assert.equal(f.calls.length, 0);
  }
});

test("requires a distinct, private repository and rechecks identity and branch before writing", async t => {
  for (const change of [
    { private: false }, { visibility: "internal" }, { full_name: source }, { id: 41 },
    { default_branch: "changed" }, { id: 99 },
  ]) {
    const f = fixture(t);
    let reads = 0;
    f.override = path => {
      if (path === "/repos/" + destination && ++reads === 2) return Response.json({ ...target, ...change });
    };
    assert.equal(await f.execute(), 1);
    assert.equal(reads, 2);
    assert.ok(!f.calls.some(call => call.method === "PUT"));
  }
});

test("does not overwrite an unreadable snapshot or retry a write conflict blindly", async t => {
  for (const status of [200, 403, 409]) {
    const f = fixture(t);
    f.override = (path, options) => {
      if (path === file && options.method === (status === 409 ? "PUT" : "GET")) {
        return Response.json({ message: "private error" }, { status });
      }
    };
    assert.equal(await f.execute(), 1);
    assert.equal(f.calls.filter(call => call.method === "PUT").length, status === 409 ? 1 : 0);
    assert.doesNotMatch(f.logs.join(), /private|fixture/);
  }
});

test("preserves successes, repairs gaps with the previous SHA and leaves earlier dates intact", async t => {
  const f = fixture(t);
  f.override = path => {
    if (path.endsWith("/views")) return Response.json({ message: "private error" }, { status: 403 });
    if (path.endsWith("/one")) throw new DOMException("private error", "TimeoutError");
    if (path.endsWith("/two")) return Response.json({ downloads: 0 });
    if (path.startsWith("/search/")) return Response.json({ total_count: 0, incomplete_results: true, items: [] });
  };
  assert.equal(await f.execute(), 1);
  const r = f.writes[0].snapshot.records;
  assert.equal(r.views.reason, 403);
  assert.equal(r["npm:@firstpick/one"].reason, "timeout");
  assert.equal(r["npm:@firstpick/two"].status, "error");
  assert.equal(r["search:pi coding agent"].status, "error");
  assert.equal(r.paths.status, "ok");
  assert.doesNotMatch(JSON.stringify(r), /private error/);
  assert.doesNotMatch(f.logs.join(), /private error|private-referrer|fixture|private-stats/);

  f.override = undefined;
  assert.equal(await f.execute(day + "T11:00:00Z"), 0);
  const repaired = f.writes[1];
  assert.equal(repaired.body.sha, "blob-1");
  assert.deepEqual(repaired.snapshot.records.paths, r.paths);
  assert.equal(repaired.snapshot.records.views.status, "ok");
  assert.equal(f.calls.filter(call => call.url.pathname.endsWith("/paths")).length, 1);
  assert.equal(await f.execute(day + "T12:00:00Z"), 0);
  assert.equal(f.writes.length, 2);
  assert.equal(await f.execute("2026-01-10T00:00:00Z"), 0);
  assert.equal(f.files.size, 2);
  assert.equal(f.files.get(file).sha, "blob-2");
});

test("npm 404 means unavailable, remains retryable and never becomes zero downloads", async t => {
  const f = fixture(t);
  f.override = path => path.endsWith("/two") && missing();
  assert.equal(await f.execute(), 0);
  const record = f.writes[0].snapshot.records["npm:@firstpick/two"];
  assert.equal(record.status, "unavailable");
  assert.equal(record.value, undefined);
  assert.equal(await f.execute(day + "T11:00:00Z"), 0);
  assert.equal(f.writes.length, 1);
  f.override = undefined;
  assert.equal(await f.execute(day + "T12:00:00Z"), 0);
  assert.deepEqual(f.writes[1].snapshot.records["npm:@firstpick/two"].value, week);
});

test("stops before collecting any metrics when the destination is public", async t => {
  const f = fixture(t);
  f.override = () => Response.json({ ...target, private: false, visibility: "public" });
  assert.equal(await f.execute(), 1);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url.pathname, "/repos/" + destination);
  assert.equal(f.calls[0].method, "GET");
});

test("flags a missing npm feed even when each individual package returns 404", async t => {
  const f = fixture(t);
  f.override = path => path.startsWith("/downloads/") && missing();
  assert.equal(await f.execute(), 1);
  assert.equal(f.writes[0].snapshot.records["npm:@firstpick/one"].status, "unavailable");
  assert.equal(f.writes[0].snapshot.records.views.status, "ok");
});

test("a retry after a lost write response recognizes the saved day", async t => {
  const f = fixture(t);
  f.override = (path, options) => {
    if (options.method === "PUT") {
      const { content } = JSON.parse(options.body);
      f.files.set(path, { type: "file", encoding: "base64", content, sha: "saved" });
      throw new Error("private error");
    }
  };
  assert.equal(await f.execute(), 1);
  assert.doesNotMatch(f.logs.join(), /private error/);
  f.override = undefined;
  assert.equal(await f.execute(), 0);
  assert.equal(f.calls.filter(call => call.method === "PUT").length, 1);
});

test("a retired package error stays in history without failing today's active checks", async t => {
  const f = fixture(t);
  f.override = path => path.endsWith("/two") && new Response("", { status: 503 });
  assert.equal(await f.execute(), 1);
  const saved = f.writes[0].snapshot.records["npm:@firstpick/two"];
  assert.equal(saved.status, "error");
  rmSync(join(f.root, "folder-two"), { recursive: true });
  assert.equal(await f.execute(), 0);
  assert.equal(f.writes.length, 1);
});
