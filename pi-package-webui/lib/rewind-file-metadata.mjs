import { spawn, spawnSync } from "node:child_process";
import { chmod, chown, lstat } from "node:fs/promises";
import path from "node:path";

const LSTAT_BATCH = 128;
const LS_BATCH = 500;
const FORMAT = 2;

// Git stores only whether a file is executable. These values hold the rest of
// what decides who can read a file, plus markers for metadata we cannot restore.
const describe = (info, hasAcl) => `${(info.mode & 0o7777).toString(8)}:${info.uid}:${info.gid}${hasAcl ? "+" : ""}${info.isFile() && info.nlink > 1 ? "!" : ""}`;

function parse(value) {
  const match = /^([0-7]+):(\d+):(\d+)(\+?)(!?)$/.exec(value || "");
  return match && { mode: Number.parseInt(match[1], 8), uid: Number(match[2]), gid: Number(match[3]), acl: match[4] === "+", hardlink: match[5] === "!" };
}

let aclInspectionSupported;
export function supportsRewindFileMetadata() {
  if (aclInspectionSupported === undefined) {
    // A tool that silently omits ACLs cannot tell us which changes are safe.
    const version = process.platform === "linux" && spawnSync("ls", ["--version"], {
      encoding: "utf8", timeout: 1_000, env: { ...process.env, LC_ALL: "C" },
    });
    aclInspectionSupported = version?.status === 0 && /^ls \(GNU coreutils\)/.test(version.stdout);
  }
  return aclInspectionSupported;
}

function listLong(root, paths, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn("ls", ["-ldnq", "--", ...paths], { cwd: root, env: { ...process.env, LC_ALL: "C" }, stdio: ["ignore", "pipe", "ignore"], signal });
    let output = "";
    child.stdout.setEncoding("latin1").on("data", (chunk) => { output += chunk; });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve(output) : reject(new Error("Files changed while their permissions were being read")));
  });
}

/** Node cannot read access control lists, but `ls -l` marks them after the mode. */
async function pathsWithAcl(root, paths, signal) {
  if (!paths.length || !/^\S{10}\+/m.test(await listLong(root, paths, signal))) return [];
  if (paths.length === 1) return paths;
  const half = Math.ceil(paths.length / 2);
  return [...await pathsWithAcl(root, paths.slice(0, half), signal), ...await pathsWithAcl(root, paths.slice(half), signal)];
}

/** Read the permissions of `paths`, relative to `root`. Missing paths and symbolic links are left out. */
export async function readMetadata(root, paths, signal) {
  const infos = new Map();
  for (let start = 0; start < paths.length; start += LSTAT_BATCH) {
    signal?.throwIfAborted();
    const batch = paths.slice(start, start + LSTAT_BATCH);
    const found = await Promise.all(batch.map((item) => lstat(path.join(root, item)).catch((error) => {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
      throw error;
    })));
    for (const [index, info] of found.entries()) if (info && !info.isSymbolicLink()) infos.set(batch[index], info);
  }
  const existing = [...infos.keys()];
  const withAcl = new Set();
  for (let start = 0; start < existing.length; start += LS_BATCH) for (const item of await pathsWithAcl(root, existing.slice(start, start + LS_BATCH), signal)) withAcl.add(item);
  return new Map([...infos].map(([item, info]) => [item, describe(info, withAcl.has(item))]));
}

export function parentFolders(paths) {
  const folders = new Set();
  for (const item of paths) for (let slash = item.indexOf("/"); slash !== -1; slash = item.indexOf("/", slash + 1)) folders.add(item.slice(0, slash));
  return [...folders];
}

function group(entries) {
  const groups = {};
  for (const [item, value] of entries) (groups[value] ||= []).push(item);
  return groups;
}

export function encodeSnapshotState({ head, branch, files, folders }) {
  const fileGroups = group(files);
  // Nearly every file shares one value, so that one is stored without its paths.
  const common = Object.keys(fileGroups).sort((left, right) => fileGroups[right].length - fileGroups[left].length)[0] || "";
  delete fileGroups[common];
  return JSON.stringify({ format: FORMAT, head, branch, common, files: fileGroups, folders: group(folders) });
}

/** @returns null when the text is not a state this version can read. */
export function decodeSnapshotState(text, regularFiles) {
  try {
    const state = JSON.parse(text);
    if (state.format !== FORMAT || typeof state.head !== "string" || (regularFiles.length && !parse(state.common))) return null;
    const ungroup = (groups) => Object.entries(groups).flatMap(([value, items]) => {
      if (!parse(value)) throw new Error("unknown permissions");
      return items.map((item) => [item, value]);
    });
    return { head: state.head, branch: state.branch ?? null, files: new Map([...regularFiles.map((item) => [item, state.common]), ...ungroup(state.files)]), folders: new Map(ungroup(state.folders)) };
  } catch {
    return null;
  }
}

/** Why these permissions could not be put back exactly, or "" when they can. */
export function unsupportedMetadata(value, { folder = false } = {}) {
  const parsed = parse(value);
  if (!parsed) return "unknown permissions";
  if (parsed.acl) return "an access control list";
  if (parsed.hardlink) return "another hard link";
  if (parsed.uid !== process.geteuid()) return "another owner";
  if (parsed.gid !== process.getegid() && !process.getgroups().includes(parsed.gid)) return "a group you do not belong to";
  if (!folder && parsed.mode & 0o7000) return "special permission bits";
  return "";
}

/** Set group, then mode: changing the group last could expose the file to the wrong group. */
export async function applyMetadata(target, value) {
  const wanted = parse(value);
  if ((await lstat(target)).gid !== wanted.gid) await chown(target, -1, wanted.gid);
  await chmod(target, wanted.mode);
}
