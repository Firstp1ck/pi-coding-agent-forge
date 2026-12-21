import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const skill = fileURLToPath(new URL("../skills/rewrite-in-rust/", import.meta.url));
const catalogue = readFileSync(path.join(skill, "references/DECISIONS.md"), "utf8").split("## Round two")[0];
const roundOne = [...catalogue.matchAll(/\*\*(D-[A-Z]+-\d\d) /g)].map((match) => match[1]);

function workspace(t, files) {
  const root = mkdtempSync(path.join(tmpdir(), "check-migration-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), content);
  }
  return root;
}

function run(args, script = path.join(skill, "scripts/check-migration.mjs")) {
  const result = spawnSync(process.execPath, [script, ...args], { encoding: "utf8", timeout: 30_000 });
  return { ...result, data: result.stdout.startsWith("{") ? JSON.parse(result.stdout) : undefined };
}

const contract = (rows) => `# Migration contract\n\n| ID | Answer | Source | Date |\n| --- | --- | --- | --- |\n${rows.join("\n")}\n`;
const complete = roundOne.map((id) => `| ${id} | keep | default accepted | 2026-10-15 |`);
const register = (rows) => ["id\tlocation\tcase\tinvariant\tsafe_oracle\tbenchmark\trevision\tstatus", ...rows].join("\n");

const cleanRust = `
// unsafe { in a comment } and MIGRATION is not a marker
/* outer /* unsafe { nested } */ todo!() */
type Callback = unsafe extern "C" fn(i32);
const TEXT: &str = "unsafe { not code } todo!()";
const RAW: &str = r#"unsafe { "quoted" }"#;
const QUOTE: char = '"';
fn borrow<'a>(value: &'a u8) -> &'a u8 { value }
// SAFETY: the pointer comes from Box::into_raw and is freed once.
unsafe impl Send for Handle {}
fn close(handle: *mut Raw) {
    // SAFETY: the caller owns the handle.
    let status =
        unsafe { raw_close(handle) };
}
`;

test("a complete record with registered unsafe code has no findings", (t) => {
  const root = workspace(t, {
    "migration/CONTRACT.md": contract([...complete, "| D-DEV-01 | Open-ended ranges return an error | interview | 2026-10-16 |"]),
    "migration/unsafe-register.tsv": register([
      "UNS-1\tparser-sys/src/lib.rs:9\tffi\tfreed once\t-\t-\tabc\treviewed",
      "UNS-2\tparser-sys/src/lib.rs:13\tffi\towned\t-\t-\tabc\treviewed",
    ]),
    "crates/parser-sys/src/lib.rs": cleanRust,
    "crates/target/debug/generated.rs": "unsafe { ignored() }",
  });
  const result = run(["--records", path.join(root, "migration"), "--rust", path.join(root, "crates")]);
  assert.deepEqual(result.data.findings, []);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.data.rust, { files: 1, unsafeSites: 2 });
  assert.deepEqual(result.data.notChecked, []);
});

test("missing, open, duplicate, unsourced and unknown decisions are findings", (t) => {
  const rows = complete.slice(1);
  rows[0] = `| ${roundOne[1]} | open | | |`;
  rows[1] = `| ${roundOne[2]} | keep | | |`;
  rows.push(rows[2], "| D-SCOPE-99 | keep | interview | 2026-10-15 |");
  const root = workspace(t, { "CONTRACT.md": contract(rows) });
  const result = run(["--records", root]);
  assert.equal(result.status, 1);
  const problems = Object.fromEntries(result.data.findings.map(({ id, problem }) => [id, problem]));
  assert.deepEqual(problems, {
    [roundOne[0]]: "missing from the decision table",
    [roundOne[1]]: "still open",
    [roundOne[2]]: "no source recorded",
    [roundOne[3]]: "recorded more than once",
    "D-SCOPE-99": "ID is not in the catalogue",
  });
  assert.deepEqual(result.data.notChecked, ["unsafe code", "placeholders"]);
});

test("unjustified unsafe code, unmeasured hot paths and placeholders are findings", (t) => {
  const root = workspace(t, {
    "migration/CONTRACT.md": contract(complete),
    "migration/unsafe-register.tsv": register(["UNS-3\tsrc/gather.rs:2\tperformance\tbounds\tgather_checked\t-\tabc\treviewed"]),
    "src/gather.rs": "fn gather() {\n    unsafe { read() }\n}\n",
    "src/other.rs": "// MIG-7: finish\nfn later() { todo!(\"MIG-042: port\") }\npub unsafe fn raw() {}\n",
  });
  const result = run(["--records", path.join(root, "migration"), "--rust", path.join(root, "src")]);
  assert.equal(result.status, 1);
  assert.deepEqual(result.data.findings.map(({ problem, where }) => `${path.basename(where)} ${problem}`).sort(), [
    "gather.rs:2 no SAFETY comment",
    "other.rs 1 unsafe sites but 0 register entries",
    "other.rs:1 MIG-7",
    "other.rs:2 todo!",
    "other.rs:3 no SAFETY comment",
    "unsafe-register.tsv performance entry without benchmark",
  ]);
});

test("usage errors exit 2 and a symlinked skill still finds its catalogue", (t) => {
  for (const args of [[], ["--records"], ["--records", "/nonexistent-directory"], ["--fix"]]) {
    assert.equal(run(args).status, 2, args.join(" "));
  }
  assert.equal(run(["--help"]).status, 0);
  const root = workspace(t, { "CONTRACT.md": contract(complete) });
  symlinkSync(skill, path.join(root, "linked"));
  assert.equal(run(["--records", root], path.join(root, "linked/scripts/check-migration.mjs")).status, 0);
});
