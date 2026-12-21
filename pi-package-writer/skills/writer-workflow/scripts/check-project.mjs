#!/usr/bin/env node
import { readFile, readdir, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';

const HELP = `Usage: check-project.mjs <project-directory | text-file>

Read-only. Prints JSON with the word count and state of each unit.
For a project it also checks that the paths named in progress.md exist.

Exit codes: 0 no finding, 1 findings, 2 usage or missing input`;
const UNIT_DIRS = ['chapters', 'scenes', 'volumes', 'scripts', 'revisions'];
const MAX_BYTES = 8 * 1024 * 1024;
const MARKER = '<!-- writer:planned -->';
const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' });

class UsageError extends Error {}

// Japanese and Chinese have no spaces, so whitespace splitting would count a page as one word.
function countWords(text) {
  const prose = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').replace(/<!--[\s\S]*?-->/g, '').replace(/^#{1,6} .*$/gm, '');
  if (!/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(prose)) {
    return prose.split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word)).length;
  }
  let words = 0;
  for (const part of segmenter.segment(prose)) if (part.isWordLike) words++;
  return words;
}

async function readUnit(root, path) {
  const info = await stat(path);
  const file = relative(root, path) || path;
  if (info.size > MAX_BYTES) return { file, state: 'not read', reason: 'larger than 8 MiB' };
  const text = await readFile(path, 'utf8');
  if (text.includes(MARKER)) return { file, state: 'reserved', words: 0 };
  const words = countWords(text);
  return { file, state: words ? 'has text' : 'empty', words };
}

async function units(root) {
  const found = [];
  for (const dir of UNIT_DIRS) {
    let names;
    try { names = await readdir(join(root, dir), { withFileTypes: true }); }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    for (const entry of names.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isFile() && /\.(md|txt)$/i.test(entry.name)) found.push(await readUnit(root, join(root, dir, entry.name)));
    }
  }
  return found;
}

function namedPaths(progress) {
  const names = new Set();
  for (const match of progress.matchAll(/(?:^|[\s`("'<])((?:chapters|scenes|volumes|scripts|revisions|imports|characters|world|reviews)\/[^\s`"'<>()]+\.(?:md|txt))/gm)) names.add(match[1]);
  return [...names];
}

async function checkProject(root) {
  const findings = [];
  const list = await units(root);
  for (const unit of list) {
    if (unit.state === 'empty' || unit.state === 'not read') findings.push({ kind: unit.state.replace(' ', '-'), file: unit.file });
  }
  let progress;
  try { progress = await readFile(join(root, 'progress.md'), 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (progress === undefined) findings.push({ kind: 'missing-checkpoint', file: 'progress.md' });
  else for (const name of namedPaths(progress)) {
    const target = resolve(root, name);
    const inside = relative(root, target);
    if (inside.startsWith('..') || isAbsolute(inside)) { findings.push({ kind: 'path-outside-project', file: name }); continue; }
    try { await stat(target); } catch { findings.push({ kind: 'missing-file', file: name, namedIn: 'progress.md' }); }
  }
  const text = list.filter(unit => unit.state === 'has text');
  return {
    units: list,
    totals: { withText: text.length, reserved: list.filter(unit => unit.state === 'reserved').length, words: text.reduce((sum, unit) => sum + unit.words, 0) },
    findings,
  };
}

async function main(args) {
  if (args.includes('--help') || args.includes('-h')) { console.log(HELP); return 0; }
  if (args.length !== 1 || args[0].startsWith('-')) throw new UsageError('Give one project directory or text file.');
  const path = resolve(args[0]);
  let info;
  try { info = await stat(path); } catch { throw new UsageError(`Not found: ${args[0]}`); }
  if (info.isFile()) {
    const unit = await readUnit(path, path);
    console.log(JSON.stringify(unit, null, 2));
    return unit.state === 'has text' ? 0 : 1;
  }
  const report = await checkProject(path);
  if (!report.units.length && report.findings.some(finding => finding.kind === 'missing-checkpoint')) throw new UsageError('No writing project here: neither progress.md nor unit files found.');
  console.log(JSON.stringify(report, null, 2));
  return report.findings.length ? 1 : 0;
}

try { process.exitCode = await main(process.argv.slice(2)); }
catch (error) {
  console.error(error instanceof UsageError ? `${error.message}\n\n${HELP}` : error.message);
  process.exitCode = 2;
}
