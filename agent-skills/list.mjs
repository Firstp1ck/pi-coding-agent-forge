#!/usr/bin/env node
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, 'dist/skills');
const names = readdirSync(root).sort();
const [option, name] = process.argv.slice(2);
const read = skill => readFileSync(join(root, skill, 'SKILL.md'), 'utf8');

if (option === '--help') {
  console.log('firstpick-skills [name-fragment]\nfirstpick-skills --show <exact-name>');
} else if (option === '--show') {
  if (names.includes(name)) {
    process.stdout.write(read(name));
  } else {
    console.error('Unknown skill. Run firstpick-skills to list available names.');
    process.exitCode = 1;
  }
} else {
  for (const skill of names.filter(entry => entry.includes(option ?? ''))) {
    const description = read(skill).match(/^description: (.+)$/m)[1];
    console.log(skill + '  ' + (description.startsWith('"') ? JSON.parse(description) : description));
  }
}
