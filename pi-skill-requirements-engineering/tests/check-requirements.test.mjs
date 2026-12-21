import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const skill = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../skills/requirements-engineering');
const script = path.join(skill, 'scripts/check_requirements.py');

function run(text) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'req-'));
  try {
    const file = path.join(dir, 'requirements.md');
    writeFileSync(file, text);
    const result = spawnSync('python3', ['-B', script, file], { encoding: 'utf8', timeout: 30_000 });
    return { status: result.status, report: result.stdout ? JSON.parse(result.stdout) : null };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the example in the skill passes its own check', () => {
  const example = readFileSync(path.join(skill, 'SKILL.md'), 'utf8').match(/```text\n(P-1:[\s\S]*?)```/)[1];
  const { status, report } = run(example);
  assert.deepEqual([status, report.requirements, report.problems, report.findings], [0, 1, 1, []]);
});

test('defects are found in headings and bullet fields', () => {
  const { status, report } = run(`## P-1: Waiting time
## P-2: Nobody uses this

## REQ-1, version 1
- Problem: P-7
- Status: agreed
- Agreed by: open
- **Wording:** The search shall be fast.
- Source: Interview
- Acceptance criteria:
  - Results appear within 2 s for 50 users.

## REQ-1, version 1
- Problem: P-1
- Wording: The system shall list orders.
- Source: Interview
`);
  assert.equal(status, 1);
  assert.deepEqual(report.findings.map((f) => `${f.line} ${f.rule}`), [
    '5 unknown-problem', '8 not-testable', '4 agreed-by-nobody', '13 duplicate-id', '13 missing-criteria', '2 unused-problem',
  ]);
});

test('text without requirements is an input error', () => {
  assert.equal(run('# Notes\n').status, 2);
});
