import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { agents, installBundle } from './agents.mjs';
import { catalogFromSources, source, tracked } from '../agent-skills/catalog.mjs';

const read = name => readFileSync(join(import.meta.dirname, '..', name), 'utf8');
const portableHosts = agents.map(agent => agent.name);
const bundle = 'agent-skills';

function skillDescription(id, skill) {
  const adapter = 'agent-skills/adapters/' + skill + '.md';
  if (tracked.has(adapter)) return source(adapter).toString().split('\n', 1)[0];
  const text = source(`${id}/skills/${skill}/SKILL.md`).toString();
  const description = text.match(/^description: (.+)$/m)[1];
  return description.startsWith('"') ? JSON.parse(description) : description;
}

function section(markdown, heading) {
  return markdown.split(/^## /m).slice(1)
    .find(part => heading.test(part.split('\n')[0]))?.split('\n').slice(1).join('\n').trim() || '';
}

// Present the documented instructions as text, never executable markup.
export function plain(text) {
  return text.replace(/!?\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*|`|^> ?|^### /gm, '').replace(/^-(?= )/gm, '•').trim();
}

export function summary(readme) {
  return {
    notes: plain(section(readme, /^(Before you start|Keep in mind|Keep it private)$/)),
    features: section(readme, /^(What you can do|Helpful when)$/)
      .split('\n').filter(line => line.startsWith('- ')).slice(0, 5).map(line => plain(line.slice(2))),
  };
}

function installSteps(id, name, readme) {
  if (id === bundle) return [installBundle];
  if (/Once published|After publication/.test(readme)) return [];
  const commands = readme.split('\n').filter(line => /^pi install npm:@firstpick\/[a-z0-9-]+$/.test(line));
  if (!commands.includes('pi install npm:' + name)) throw Error('Check the install command for ' + id);
  return [...new Set(commands)];
}

export function ompSupport(record = read('omp.md')) {
  const rows = record.split('## Package declarations\n')[1].split('\n## ')[0];
  const accepted = new Map([...rows.matchAll(/^\| (@firstpick\/[^ ]+) \| ([^ ]+) \| accepted-local-evidence \|/gm)]
    .map(([, name, version]) => [name, version]));
  // Later records in omp.md supersede the table for these two packages.
  accepted.set('@firstpick/pi-package-qt-webui', '0.2.7');
  accepted.set('@firstpick/pi-package-skill-lifecycle', '0.1.10');
  // The December mergers in omp.md supersede these results, but not a later check.
  const beforeMerge = new Map();
  for (const [skill, version] of [['architecture-review', '0.1.6'], ['code-quality', '0.1.9'], ['research-orchestration', '0.1.9']]) {
    const name = '@firstpick/pi-skill-' + skill;
    if (accepted.get(name) !== version) continue;
    beforeMerge.set(name, version);
    accepted.delete(name);
  }
  return {accepted, beforeMerge};
}

export function catalog() {
  const portable = catalogFromSources();
  const {accepted: omp, beforeMerge} = ompSupport();
  const active = read('README.md').split('### Deprecated skills')[0];
  const entries = [...active.matchAll(/^- \*\*\[([^\]]+)\]\((pi-(?:skill|package|extension)-[a-z0-9-]+)\/README.md\)\*\* (.+)$/gm)]
    .map(([, title, id, description]) => ({
      id, title: title.replace(/ for Pi(?: and OMP)?$/, ''),
      description: plain(description.replace(/^— /, '').replace(/^[a-z]/, c => c.toUpperCase())),
      type: {skill: 'Skill', extension: 'Extension', package: 'Package'}[id.split('-')[1]],
    }));
  entries.unshift({
    id: bundle, title: 'Firstpick Agent Skills', type: 'Package',
    description: 'Choose a coding or writing skill for your project. Link it to one agent or share it across tools.',
  });
  const priority = ['pi-package-webui', 'pi-extension-grill-me', 'pi-skill-frontend-design', bundle, 'pi-extension-docx', 'pi-package-learnings'];
  const rank = id => priority.includes(id) ? priority.indexOf(id) : priority.length;
  return entries.filter(({id}) => id !== 'pi-extension-gui-testing')
    .sort((a, b) => rank(a.id) - rank(b.id) || a.title.localeCompare(b.title, 'en'))
    .map(entry => {
      const {id} = entry;
      const file = path => id === bundle ? read(id + '/' + path) : source(id + '/' + path).toString();
      const readme = file('README.md');
      const {name, version, keywords, pi, private: internal} = JSON.parse(file('package.json'));
      if (internal || !/^@firstpick\/[a-z0-9-]+$/.test(name)) throw Error('Check public package ' + id);
      const skills = portable[id] || [];
      const tasks = Object.fromEntries(skills.map(skill => [skill, skillDescription(id, skill)]));
      const hosts = id === bundle ? [...portableHosts] : ['Pi'];
      if (omp.has(name)) hosts.push('OMP');
      if (skills.length) hosts.push(...portableHosts);
      const search = [entry.title, entry.description, name, id, ...hosts, ...skills, ...(keywords || []), plain(readme.split(/^## Related packages$/m)[0])].join(' ');
      const imageAlt = [...readme.matchAll(/^!\[([^\]]+)\]\(([^)]+)\)/gm)]
        .find(([, , path]) => path === pi?.image || pi?.image?.endsWith('/' + path))?.[1] ?? entry.title;
      return {...entry, name, version, ompVersion: omp.get(name), ompBeforeMerge: beforeMerge.get(name), image: pi?.image, imageAlt, hosts, skills, tasks, ...summary(readme), search, commands: installSteps(id, name, readme)};
    });
}
