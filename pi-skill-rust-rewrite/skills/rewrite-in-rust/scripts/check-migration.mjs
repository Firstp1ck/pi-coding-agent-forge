#!/usr/bin/env node
// Read-only consistency check for a Rust migration: decision table, unsafe register, placeholders.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const USAGE = `Usage: node check-migration.mjs [--records DIR] [--rust DIR]

--records DIR  migration records with CONTRACT.md and optionally unsafe-register.tsv
--rust DIR     Rust sources to scan for unsafe code and placeholders (target/ is skipped)

At least one is required. Changes nothing and prints JSON.
Exit: 0 no findings, 1 findings, 2 usage error.`;

function usageError(message) {
  console.error(`${message}\n\n${USAGE}`);
  process.exit(2);
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === "--help" || flag === "-h") {
      console.log(USAGE);
      process.exit(0);
    }
    if (flag !== "--records" && flag !== "--rust") usageError(`Unknown argument: ${flag}`);
    const value = argv[(index += 1)];
    if (!value) usageError(`${flag} needs a directory`);
    if (!existsSync(value) || !statSync(value).isDirectory()) usageError(`Directory not found: ${value}`);
    options[flag.slice(2)] = value;
  }
  if (!options.records && !options.rust) usageError("Nothing to check");
  return options;
}

function checkDecisions(records, findings) {
  const contract = path.join(records, "CONTRACT.md");
  if (!existsSync(contract)) {
    findings.push({ check: "decisions", problem: "CONTRACT.md not found", where: contract });
    return undefined;
  }
  // fileURLToPath of the real module path, so a symlinked skill still finds its catalogue.
  const catalogue = readFileSync(fileURLToPath(new URL("../references/DECISIONS.md", import.meta.url)), "utf8");
  const defined = new Set([...catalogue.matchAll(/\*\*(D-[A-Z]+-(?:\d\d|nn)) /g)].map((match) => match[1]));
  const roundOne = [...catalogue.split("## Round two")[0].matchAll(/\*\*(D-[A-Z]+-\d\d) /g)].map((match) => match[1]);
  const seen = new Map();
  readFileSync(contract, "utf8").split(/\r?\n/).forEach((line, index) => {
    const cells = line.split("|").map((cell) => cell.trim());
    const id = cells[1];
    if (cells[0] !== "" || !/^D-[A-Z]+-\d+$/.test(id ?? "")) return;
    const where = `${contract}:${index + 1}`;
    const report = (problem) => findings.push({ check: "decisions", id, problem, where });
    if (!defined.has(id) && !defined.has(id.replace(/\d+$/, "nn"))) report("ID is not in the catalogue");
    if (seen.has(id)) report("recorded more than once");
    seen.set(id, where);
    const [answer, source] = [cells[2] ?? "", cells[3] ?? ""];
    if (!answer || /^(open|tbd|\?|-)\s*($|[:(])/i.test(answer) || /^open$/i.test(source)) report("still open");
    else if (!source) report("no source recorded");
  });
  for (const id of roundOne) {
    if (!seen.has(id)) findings.push({ check: "decisions", id, problem: "missing from the decision table", where: contract });
  }
  return { recorded: seen.size, roundOne: roundOne.length };
}

function readRegister(records, findings) {
  const file = path.join(records, "unsafe-register.tsv");
  if (!existsSync(file)) return [];
  const [header = "", ...lines] = readFileSync(file, "utf8").split(/\r?\n/).filter((line) => line.trim());
  const columns = header.split("\t");
  return lines.map((line) => {
    const cells = line.split("\t");
    const row = Object.fromEntries(columns.map((column, index) => [column, (cells[index] ?? "").trim()]));
    for (const column of row.case === "performance" ? ["benchmark", "safe_oracle"] : []) {
      if (!row[column] || row[column] === "-") {
        findings.push({ check: "register", id: row.id, problem: `performance entry without ${column}`, where: file });
      }
    }
    return { ...row, file: (row.location ?? "").replace(/:\d+$/, "") };
  });
}

function rustFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === "target" || entry.name === ".git" ? [] : rustFiles(full);
    return entry.isFile() && entry.name.endsWith(".rs") ? [full] : [];
  }).sort();
}

// Blank out comments, strings and char literals, keeping every offset and line break.
function maskRust(source) {
  const blank = (text) => text.replace(/[^\n]/g, " ");
  let output = "";
  let index = 0;
  while (index < source.length) {
    const rest = source.slice(index, index + 260);
    let end = index;
    const raw = /^(?:b|c)?r(#*)"/.exec(rest);
    const previous = source[index - 1] ?? " ";
    if (rest.startsWith("//")) {
      end = source.indexOf("\n", index);
      if (end < 0) end = source.length;
    } else if (rest.startsWith("/*")) {
      let depth = 0;
      do {
        if (source.startsWith("/*", end)) { depth += 1; end += 2; }
        else if (source.startsWith("*/", end)) { depth -= 1; end += 2; }
        else end += 1;
      } while (depth > 0 && end < source.length);
    } else if (raw && !/\w/.test(previous)) {
      const close = source.indexOf(`"${raw[1]}`, index + raw[0].length);
      end = close < 0 ? source.length : close + 1 + raw[1].length;
    } else if (rest[0] === '"') {
      end = index + 1;
      while (end < source.length && source[end] !== '"') end += source[end] === "\\" ? 2 : 1;
      end += 1;
    } else {
      const char = /^'(?:\\(?:u\{[^}]*\}|x..|.)|[^\\'\n])'/u.exec(rest);
      if (char) end = index + char[0].length;
    }
    if (end > index) {
      output += blank(source.slice(index, end));
      index = Math.min(end, source.length);
    } else {
      output += source[index];
      index += 1;
    }
  }
  return output;
}

function hasSafetyNote(lines, masked, line) {
  if (/SAFETY:/.test(lines[line])) return true;
  let current = line - 1;
  // `let value =` or an opening bracket on the line above belongs to the same statement.
  if (current >= 0 && /[=(,]\s*$/.test(masked[current])) current -= 1;
  while (current >= 0 && /^\s*(\/\/|\/\*|\*|#\[)/.test(lines[current])) {
    if (/SAFETY:|# Safety/.test(lines[current])) return true;
    current -= 1;
  }
  return false;
}

function samePath(left, right) {
  return left === right || left.endsWith(`/${right}`) || right.endsWith(`/${left}`);
}

function checkRust(root, register, findings) {
  const files = rustFiles(root);
  let unsafeSites = 0;
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    const lines = source.split("\n");
    const code = maskRust(source);
    const masked = code.split("\n");
    const relative = path.relative(root, file).split(path.sep).join("/");
    const lineOf = (offset) => code.slice(0, offset).split("\n").length - 1;
    let sites = 0;
    for (const match of code.matchAll(/\bunsafe\b(?=\s*(\{|impl\b|trait\b|extern\b|fn\b))/g)) {
      // `unsafe fn(...)` without a name is a function pointer type, not unsafe code.
      if (/^unsafe\s+(?:extern\s+)?fn\s*\(/.test(code.slice(match.index))) continue;
      sites += 1;
      const line = lineOf(match.index);
      if (!hasSafetyNote(lines, masked, line)) {
        findings.push({ check: "unsafe", problem: "no SAFETY comment", where: `${relative}:${line + 1}` });
      }
    }
    unsafeSites += sites;
    if (register && sites > 0) {
      const entries = register.filter((row) => row.file && samePath(row.file, relative)).length;
      if (entries < sites) {
        findings.push({ check: "unsafe", problem: `${sites} unsafe sites but ${entries} register entries`, where: relative });
      }
    }
    for (const match of code.matchAll(/\b(todo|unimplemented)!/g)) {
      findings.push({ check: "placeholder", problem: match[0], where: `${relative}:${lineOf(match.index) + 1}` });
    }
    lines.forEach((text, index) => {
      if (/\bMIG-\d+/.test(text) && !/\b(todo|unimplemented)!/.test(masked[index])) {
        findings.push({ check: "placeholder", problem: text.match(/MIG-\d+/)[0], where: `${relative}:${index + 1}` });
      }
    });
  }
  if (files.length === 0) findings.push({ check: "rust", problem: "no .rs files found", where: root });
  return { files: files.length, unsafeSites };
}

const options = parseArgs(process.argv.slice(2));
const findings = [];
const decisions = options.records ? checkDecisions(options.records, findings) : undefined;
const register = options.records ? readRegister(options.records, findings) : undefined;
const rust = options.rust ? checkRust(options.rust, register, findings) : undefined;
const notChecked = [
  ...(options.records ? [] : ["decisions", "unsafe register"]),
  ...(options.rust ? [] : ["unsafe code", "placeholders"]),
];
console.log(JSON.stringify({ ok: findings.length === 0, decisions, rust, notChecked, findings }, null, 2));
process.exitCode = findings.length === 0 ? 0 : 1;
