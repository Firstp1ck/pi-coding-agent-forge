import { pacedNpmFetch } from "./npm-downloads.mjs";
import { collect, packageNames } from "./collect.mjs";

const repository = /^[a-zA-Z0-9-]+\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/;

async function request(fetcher, url, token, body) {
  const headers = token ? {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2026-03-10",
  } : {};
  if (body) headers["Content-Type"] = "application/json";
  const response = await fetcher(url, {
    headers,
    method: body ? "PUT" : "GET",
    body: body && JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw Object.assign(new Error("Request failed"), { status: response.status });
  }
  return response.json();
}

function checkDestination(metadata, destination, sourceId) {
  if (metadata.private !== true || metadata.visibility !== "private" ||
      metadata.full_name.toLowerCase() !== destination.toLowerCase() ||
      !Number.isSafeInteger(metadata.id) || String(metadata.id) === sourceId ||
      !metadata.default_branch) {
    throw new Error("Unsafe archive destination");
  }
}

async function loadDay(read, source, date) {
  let file;
  try {
    file = await read();
  } catch (error) {
    if (error.status !== 404) throw error;
    return { snapshot: { version: 1, source, date, records: {} } };
  }
  if (file.type !== "file" || file.encoding !== "base64" || !file.sha) {
    throw new Error("Unexpected archive file");
  }
  const snapshot = JSON.parse(Buffer.from(file.content, "base64").toString("utf8"));
  if (snapshot.version !== 1 || snapshot.source !== source || snapshot.date !== date ||
      !snapshot.records || typeof snapshot.records !== "object" || Array.isArray(snapshot.records) ||
      !Object.values(snapshot.records).every(record =>
        record?.observedAt?.startsWith(date + "T") &&
        (record.status === "ok" ? record.value != null : ["error", "unavailable"].includes(record.status)))) {
    throw new Error("Unexpected archive data");
  }
  return { snapshot, sha: file.sha };
}

export async function run({ env = process.env, root = ".", now = new Date(), fetcher = fetch, npmFetcher = pacedNpmFetch(), log = console.error } = {}) {
  let stage = "checking configuration and package manifests";
  try {
    const {
      GITHUB_REPOSITORY: source, GITHUB_REPOSITORY_ID: sourceId,
      ANALYTICS_REPOSITORY: destination, ANALYTICS_READ_TOKEN: reader, ANALYTICS_WRITE_TOKEN: writer,
    } = env;
    if (!repository.test(source) || !repository.test(destination) || !/^[1-9]\d*$/.test(sourceId) ||
        source.toLowerCase() === destination.toLowerCase() || !reader || !writer || reader === writer) {
      throw new Error("Invalid configuration");
    }
    const names = packageNames(root);
    const observedAt = now.toISOString();
    const date = observedAt.slice(0, 10);
    const archive = (path = "", body) =>
      request(fetcher, `https://api.github.com/repos/${destination}${path}`, writer, body);

    stage = "verifying private archive access";
    const target = await archive();
    checkDestination(target, destination, sourceId);
    const branch = target.default_branch;
    const path = `/contents/snapshots/${date}.json`;
    stage = "reading today's archive file";
    const { snapshot, sha } = await loadDay(
      () => archive(`${path}?ref=${encodeURIComponent(branch)}`), source, date
    );
    const previous = JSON.stringify(snapshot);
    stage = "collecting observations";
    const partial = await collect({
      source, names, records: snapshot.records, observedAt,
      github: path => request(fetcher, `https://api.github.com${path}`, reader),
      npm: name => request(npmFetcher, `https://api.npmjs.org/downloads/range/last-week/${name}`),
    });

    if (previous !== JSON.stringify(snapshot)) {
      stage = "rechecking private archive access";
      const current = await archive();
      checkDestination(current, destination, sourceId);
      if (current.id !== target.id || current.default_branch !== branch) throw new Error("Archive changed");
      stage = "saving the snapshot";
      const saved = await archive(path, {
        message: `Archive Forge analytics for ${date}`,
        content: Buffer.from(JSON.stringify(snapshot, null, 2) + "\n").toString("base64"),
        branch,
        sha,
      });
      if (!saved.commit?.sha) throw new Error("Unconfirmed write");
    }
    if (partial) {
      log("Incomplete snapshot. Check the private archive and retry today.");
      return 1;
    }
    return 0;
  } catch {
    // Actions logs are public. Network exceptions can contain URLs and response data.
    log(`Analytics failed while ${stage}. Check setup and retry.`);
    return 1;
  }
}

if (import.meta.main) process.exitCode = await run();
