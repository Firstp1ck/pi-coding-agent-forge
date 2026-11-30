/**
 * OMP-specific refusals for workflow task processes, loaded beside the shared policy guard.
 *
 * OMP's built-in tools accept a richer target grammar than Pi's: one argument may hold a `;`, `,` or
 * whitespace separated list, a `:selector` tail, `~`, `@` and `:` prefixes, `file://` URLs, internal
 * URLs (`local://`, `skill://`, `proc://`, ...), opaque resource URIs and HTTP URLs, and `glob` takes a
 * path-shaped `pattern`. The shared guard checks one literal path per field, which OMP would interpret
 * differently. This guard checks every target OMP could derive from an argument and refuses the
 * OMP-only forms Pi tools do not have:
 *
 * - URL, internal URL and opaque URI targets (Pi's read, grep and find only take local paths);
 * - background and service shell execution (`async`, `name`, `ready`), which Pi's bash does not offer
 *   and which could outlive the task's process group;
 * - edit calls that are not the replace shape (`path`, `old_string`, `new_string`), because other edit
 *   variants carry paths or renames inside free text. The runner pins OMP's replace variant;
 * - edits of a missing file, which OMP's native edit may recover by changing a different existing file.
 *
 * With a workflow root, every derived local target must stay inside it. In-root lists, selectors,
 * missing paths and glob patterns keep working as OMP defines them.
 */
import { lstat, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inside } from "./subprocess-policy-guard.ts";

type Verdict = { block: true; reason: string } | undefined;

const TOP_LEVEL_WHITESPACE = /\s/;
const UNICODE_SPACES = /[  -   　]/g;
const GLOB_CHARS = /[*?[{]/;
// Read selectors OMP peels from the end of a path: line ranges and tails, `raw`, `conflicts`, `img`.
const TRAILING_SELECTOR = /:(?:raw|conflicts|img|[-+\d.,L]+)$/i;
// OMP 19.2.1 `extractUriScheme` (internal-urls/parse.ts): an opaque `scheme:rest` is a URI unless the scheme
// is one letter (a drive), contains a dot (`notes.v2:12`), or `rest` is a read selector chain (`Makefile:12`).
const OPAQUE_URI = /^([a-z][a-z0-9+.-]*):(.+)$/is;
const SELECTOR_CHUNK = String.raw`(?:raw|conflicts|-?\d+(?:[-+]\d+)?(?:,\d+(?:[-+]\d+)?)*)`;
const SELECTOR_CHAIN = new RegExp(`^${SELECTOR_CHUNK}(?::${SELECTOR_CHUNK})*(?:;|$)`, "i");
const DRIVE_PREFIX = /^[A-Za-z]:(?:[\\/]|$)/;
const EDIT_REPLACE_FIELDS = new Set(["path", "old_string", "new_string", "replace_all"]);
const PATH_FIELDS = ["path", "filePath", "file_path", "directory", "cwd"];

type SplitMode = "comma" | "semicolon" | "whitespace" | "mixed";

function isSeparator(ch: string, mode: SplitMode): boolean {
  if (mode === "comma") return ch === ",";
  if (mode === "semicolon") return ch === ";";
  if (mode === "whitespace") return TOP_LEVEL_WHITESPACE.test(ch);
  return ch === "," || ch === ";" || TOP_LEVEL_WHITESPACE.test(ch);
}

/** OMP's list split: separators inside `{...}` and after `\` do not split. */
function splitTopLevel(entry: string, mode: SplitMode): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < entry.length; i++) {
    const ch = entry[i];
    if (ch === "\\" && i + 1 < entry.length) { i++; continue; }
    if (ch === "{") { depth++; continue; }
    if (ch === "}") { if (depth > 0) depth--; continue; }
    if (depth !== 0 || !isSeparator(ch, mode)) continue;
    parts.push(entry.slice(start, i));
    start = i + 1;
  }
  parts.push(entry.slice(start));
  return parts;
}

/** Plain split on every separator, so a brace that never closes cannot hide a list entry. */
function splitEverywhere(entry: string): string[] {
  return entry.split(/[;,\s]/);
}

function normalizeEntry(input: string): string {
  const trimmed = input.trim();
  return trimmed.length > 1 && trimmed.startsWith('"') && trimmed.endsWith('"') ? trimmed.slice(1, -1) : trimmed;
}

/** Every list entry OMP could split from one argument, plus the whole argument. */
function listEntries(value: string): string[] {
  const entries = new Set<string>([value, normalizeEntry(value)]);
  for (const source of [value, normalizeEntry(value)]) {
    const splits = [
      ...(["comma", "semicolon", "whitespace", "mixed"] as const).map((mode) => splitTopLevel(source, mode)),
      splitEverywhere(source),
    ];
    for (const parts of splits) for (const part of parts) entries.add(normalizeEntry(part));
  }
  entries.delete("");
  return [...entries];
}

/** The prefix rewrites OMP applies before resolving a path (`:/x`, `@/x`, `@~/x`). */
function prefixVariants(entry: string): string[] {
  const variants = new Set<string>([entry]);
  for (const value of [...variants]) {
    if (/^:(?=[/\\~]|\.\.?[/\\]|[A-Za-z]:)/.test(value)) variants.add(value.slice(1));
  }
  for (const value of [...variants]) {
    if (/^@(?=[/\\]|~(?:\/|$)|[A-Za-z]:)/.test(value)) variants.add(value.slice(1));
  }
  return [...variants];
}

/** The entry with each possible selector tail removed, plus every prefix that ends before a colon. */
function selectorVariants(entry: string): string[] {
  const variants = new Set<string>([entry]);
  let peeled = entry;
  while (TRAILING_SELECTOR.test(peeled)) {
    peeled = peeled.replace(TRAILING_SELECTOR, "");
    variants.add(peeled);
  }
  for (let index = entry.indexOf(":"); index > 0; index = entry.indexOf(":", index + 1)) variants.add(entry.slice(0, index));
  return [...variants];
}

/** Why OMP would treat this entry as something other than a local path, if it would. */
function nonLocalTarget(entry: string, tool: string): string | undefined {
  if (/^file:\/\//i.test(entry)) {
    try { fileURLToPath(entry); } catch { return "an invalid file URL"; }
    return undefined;
  }
  if (entry.includes("://")) return "a URL";
  if (tool === "read" && /^www\./i.test(entry)) return "a URL";
  // OMP maps `C:/x` to a Windows or WSL drive mount; Pi has no such target.
  if (DRIVE_PREFIX.test(entry)) return "a drive path";
  const opaque = OPAQUE_URI.exec(entry);
  if (opaque && !opaque[1].includes(".") && !SELECTOR_CHAIN.test(opaque[2])) return "a URI";
  return undefined;
}

/** Local spellings OMP resolves for one entry: unicode spaces, extended-length prefix, file URL, separators, `~`. */
function localSpellings(entry: string): string[] {
  const spellings = new Set<string>();
  let value = entry.replace(UNICODE_SPACES, " ");
  if (/^file:\/\//i.test(value)) {
    try { value = fileURLToPath(value); } catch { return []; }
  }
  value = value.replace(/^\\\\\?\\UNC\\/i, "\\\\").replace(/^\\\\\?\\/, "");
  for (const spelling of [value, value.replace(/\\/g, "/")]) {
    if (spelling.startsWith("~")) spellings.add(path.join(os.homedir(), spelling.slice(1)));
    spellings.add(spelling);
  }
  return [...spellings];
}

/** Absolute targets for one spelling: the literal path and, for a glob, its static base. */
function resolvedTargets(spelling: string, base: string, root: string): { targets: string[]; error?: string } {
  const resolveOne = (value: string) => (/^\/+$/.test(value) ? root : path.resolve(base, value));
  const targets = [resolveOne(spelling)];
  const segments = spelling.split("/");
  const firstGlob = segments.findIndex((segment) => GLOB_CHARS.test(segment));
  if (firstGlob >= 0) {
    if (segments.slice(firstGlob).some((segment) => segment === "..")) return { targets, error: "a parent reference inside a search pattern" };
    const staticBase = segments.slice(0, firstGlob).join("/");
    targets.push(firstGlob === 0 ? base : resolveOne(staticBase || "/"));
  }
  return { targets };
}

/** Stock search splits missing compound paths before deciding whether a www. entry is a URL. */
async function searchListParts(value: string, base: string): Promise<string[] | undefined> {
  for (const mode of ["semicolon", "comma", "whitespace", "mixed"] as const) {
    const rawParts = splitTopLevel(value, mode);
    if (rawParts.length < 2) continue;
    const parts = rawParts.map(normalizeEntry).filter(Boolean);
    if (!parts.length) continue;
    if (mode === "semicolon") return parts;
    const existing = await Promise.all(parts.map(async (part) => {
      try { await stat(path.resolve(base, part)); return true; } catch { return false; }
    }));
    if (mode === "comma" ? existing.some(Boolean) : existing.every(Boolean)) return parts;
  }
  return undefined;
}

/** URL fallback uses effective entries, while containment below still checks every possible spelling. */
async function grepUrlProblem(value: string, base: string): Promise<string | undefined> {
  const pending = [normalizeEntry(value)];
  while (pending.length) {
    const entry = pending.pop()!;
    const local = path.resolve(base, entry.replace(UNICODE_SPACES, " "));
    let missingLiteral = false;
    try { await lstat(local); } catch (error) {
      missingLiteral = ["ENOENT", "ENOTDIR", "ENAMETOOLONG"].includes((error as NodeJS.ErrnoException).code ?? "");
    }
    if (missingLiteral) {
      const parts = await searchListParts(entry, base);
      if (parts) { pending.push(...parts); continue; }
    }
    if (!/^www\./i.test(entry) || GLOB_CHARS.test(entry)) continue;
    // A dangling literal link prevents splitting but can still trigger stock grep's URL fallback.
    try { await stat(local); } catch (error) {
      if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) {
        return `Workflow policy denied a URL target in OMP tool 'grep': ${value}`;
      }
    }
  }
  return undefined;
}

/**
 * Checks every target OMP could derive from `value`. `bases` are the directories relative entries
 * resolve against (the workflow root, or a glob tool's search directories).
 */
async function checkValue(value: string, tool: string, root: string | undefined, bases: string[]): Promise<string | undefined> {
  if (tool === "grep") {
    for (const base of bases.length ? bases : [process.cwd()]) {
      const reason = await grepUrlProblem(value, base);
      if (reason) return reason;
    }
  }
  for (const entry of listEntries(value)) {
    for (const prefixed of prefixVariants(entry)) {
      const nonLocal = nonLocalTarget(prefixed, tool);
      if (nonLocal) return `Workflow policy denied ${nonLocal} target in OMP tool '${tool}': ${value}`;
      if (!root) continue;
      for (const candidate of selectorVariants(prefixed)) {
        for (const spelling of localSpellings(candidate)) {
          for (const base of bases) {
            const { targets, error } = resolvedTargets(spelling, base, root);
            if (error) return `Workflow policy denied ${error}: ${value}`;
            for (const target of targets) {
              if (!(await inside(root, target))) return `Workflow policy denied path outside isolated root: ${value}`;
            }
          }
        }
      }
    }
  }
  return undefined;
}

/**
 * Why an edit's source is unusable, if it is. A replace edit changes an existing file, as Pi's edit does.
 * When the named file is missing, OMP's native edit can recover by applying the change to a different
 * existing file (for example `nested/input.txt` for `input.txt`), which is an OMP-only target the workflow
 * never named. So every spelling OMP could resolve the path to must be an existing regular file now.
 * This is a check before the call, not a binding: a file removed or replaced between this check and the
 * native apply is outside what the guard can prevent.
 */
async function editSourceProblem(value: string, base: string): Promise<string | undefined> {
  for (const prefixed of prefixVariants(value)) {
    for (const spelling of localSpellings(prefixed)) {
      const target = /^\/+$/.test(spelling) ? base : path.resolve(base, spelling);
      let stats: Awaited<ReturnType<typeof stat>>;
      try { stats = await stat(target); } catch { return `Workflow policy denied an edit of a missing file (OMP would apply it to another file): ${value}`; }
      if (!stats.isFile()) return `Workflow policy denied an edit of something that is not a regular file: ${value}`;
    }
  }
  return undefined;
}

/** Absolute directories a glob call searches, for resolving its pattern entries. */
function globBases(root: string, searchPath: unknown): string[] {
  if (typeof searchPath !== "string" || !searchPath.trim()) return [root];
  const bases = new Set<string>();
  for (const entry of listEntries(searchPath)) {
    for (const prefixed of prefixVariants(entry)) {
      for (const spelling of localSpellings(prefixed)) bases.add(/^\/+$/.test(spelling) ? root : path.resolve(root, spelling));
    }
  }
  return [...bases];
}

export async function checkOmpToolCall(tool: string, input: Record<string, unknown> | undefined, root: string | undefined): Promise<Verdict> {
  const args = input ?? {};
  if (tool === "bash") {
    if (args.async === true || args.name !== undefined || args.ready !== undefined) {
      return { block: true, reason: "Workflow policy denied background or service shell execution." };
    }
  }
  if (tool === "edit") {
    const unexpected = Object.keys(args).filter((key) => !EDIT_REPLACE_FIELDS.has(key));
    if (unexpected.length > 0 || typeof args.path !== "string") {
      return { block: true, reason: "Workflow policy accepts only replace-style edits (path, old_string, new_string)." };
    }
  }

  const bases = root ? [root] : [];
  for (const field of PATH_FIELDS) {
    const value = args[field];
    if (typeof value !== "string") continue;
    const reason = await checkValue(value, tool, root, bases);
    if (reason) return { block: true, reason };
  }
  if (tool === "glob" && typeof args.pattern === "string") {
    const reason = await checkValue(args.pattern, tool, root, root ? globBases(root, args.path) : []);
    if (reason) return { block: true, reason };
  }
  if (tool === "edit") {
    // Relative paths resolve against the task's working directory, which is the workflow root when one is set.
    const reason = await editSourceProblem(args.path as string, root ?? process.cwd());
    if (reason) return { block: true, reason };
  }
  return undefined;
}

export default function workflowOmpToolGuard(pi: { on(event: "tool_call", handler: (event: any) => Promise<Verdict>): void }, root: string | undefined) {
  pi.on("tool_call", async (event: any) => checkOmpToolCall(String(event?.toolName ?? ""), event?.input as Record<string, unknown> | undefined, root));
}
