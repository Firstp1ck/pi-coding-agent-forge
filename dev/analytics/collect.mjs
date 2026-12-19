import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const searches = ["pi coding agent", "pi coding agent extensions", "pi coding agent skills",
  "pi coding agent webui", "pi coding agent web ui"];
const searchLimit = 100;

export function packageNames(root) {
  const names = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const file = join(root, entry.name, "package.json");
    if (!entry.isDirectory() || !existsSync(file)) continue;
    const manifest = JSON.parse(readFileSync(file, "utf8"));
    if (manifest.private) continue;
    if (!/^@firstpick\/[a-z0-9][a-z0-9._-]*$/.test(manifest.name)) {
      throw new Error("Unexpected package name");
    }
    names.push(manifest.name);
  }
  if (!names.length || names.length > 200 || new Set(names).size !== names.length) {
    throw new Error("Check package inventory");
  }
  return names.sort();
}

function count(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Invalid count");
  return value;
}

function totals(row) {
  return { count: count(row.count), uniques: count(row.uniques) };
}

function traffic(kind, data) {
  const days = data[kind].map(row => {
    if (!Number.isFinite(Date.parse(row.timestamp))) throw new Error("Invalid traffic date");
    return { timestamp: row.timestamp, ...totals(row) };
  });
  return { ...totals(data), days };
}

function popular(field, rows) {
  return rows.map(row => {
    if (typeof row[field] !== "string") throw new Error("Invalid traffic entry");
    return { [field]: row[field], ...totals(row) };
  });
}

function rank(source, data) {
  const total = count(data.total_count);
  if (data.incomplete_results !== false || !Array.isArray(data.items) ||
      data.items.length !== Math.min(searchLimit, total)) {
    throw new Error("Incomplete search");
  }
  const names = data.items.map(item => item.full_name.toLowerCase());
  const index = names.indexOf(source.toLowerCase());
  return { position: index === -1 ? null : index + 1, checked: names.length, total };
}

function downloads(name, data) {
  if (data.package !== name || !Array.isArray(data.downloads) || data.downloads.length !== 7) {
    throw new Error("Invalid download range");
  }
  return data.downloads.map(({ day, downloads }) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("Invalid npm date");
    return { day, downloads: count(downloads) };
  });
}

export async function collect({ source, names, records, github, npm, observedAt }) {
  const repo = `/repos/${source}`;
  let failed = false;
  async function observe(key, read, isPackage = false) {
    const previous = records[key];
    if (previous?.status === "ok") return;
    try {
      records[key] = { status: "ok", observedAt, value: await read() };
    } catch (error) {
      const status = isPackage && error.status === 404 ? "unavailable" : "error";
      if (status === "error") failed = true;
      const reason = error.status ?? (error.name === "TimeoutError" ? "timeout" : "invalid response or network error");
      if (previous?.status !== status || previous.reason !== reason) {
        records[key] = { status, observedAt, reason };
      }
    }
  }

  await observe("repository", async () => {
    const data = await github(repo);
    return { stars: count(data.stargazers_count), forks: count(data.forks_count) };
  });
  for (const kind of ["views", "clones"]) {
    await observe(kind, async () => traffic(kind, await github(`${repo}/traffic/${kind}?per=day`)));
  }
  for (const [kind, field] of [["referrers", "referrer"], ["paths", "path"]]) {
    await observe(kind, async () => popular(field, await github(`${repo}/traffic/popular/${kind}`)));
  }
  for (const query of searches) {
    const params = new URLSearchParams({ q: query, per_page: searchLimit });
    await observe(`search:${query}`, async () => rank(source, await github(`/search/repositories?${params}`)));
  }

  for (let i = 0; i < names.length; i += 4) {
    await Promise.all(names.slice(i, i + 4).map(name =>
      observe(`npm:${name}`, async () => downloads(name, await npm(name)), true)
    ));
  }
  return failed || !names.some(name => records[`npm:${name}`].status === "ok");
}
