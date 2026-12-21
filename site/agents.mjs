import { portableExamples, portableArguments } from './portable-examples.mjs';

export const installBundle = 'npm install -D --ignore-scripts skills @firstpick/agent-skills';

export const agents = [
  {
    id: 'codex', name: 'Codex', prefix: '$', folder: '.codex/skills',
    support: 'Tested with Codex CLI 0.179.0 in a trusted Git repository. Other Codex clients may require the shared folder.',
    intro: 'Trace a design decision through a repository with Architecture Review. Add one skill to your project and call it by name in Codex.',
    start: 'architecture-review',
    next: ['repo-explorer', 'test-plan-generator', 'code-quality'],
    tip: 'Type $ in a fresh Codex session and look for the skill in the list. If it’s missing, check that the session is open in the same project.',
  },
  {
    id: 'claude-code', name: 'Claude Code', prefix: '/', folder: '.claude/skills',
    support: 'Claude Code looks for project skills here. Check for an existing skill with the same name first.',
    intro: 'Review a change before you open a pull request. Start with Code Quality, then use a separate skill to write the PR or check its test coverage.',
    start: 'code-quality',
    next: ['pr-writing', 'test-plan-generator', 'architecture-review'],
    tip: 'Open Claude Code in the project and type / to find the skill. If the name is already in use, check for another copy before enabling it again.',
  },
  {
    id: 'antigravity', name: 'Antigravity', folder: '.agent/skills',
    support: 'Antigravity supports this older folder name for compatibility. Check that your client discovers the skill.',
    intro: 'Use Frontend Design to plan a screen and its interactions in Antigravity. Try a concrete request, then compare the result at desktop and phone sizes.',
    start: 'frontend-design',
    next: ['ui-comparison', 'desktop-visual-design', 'acceptance-tester'],
    tip: 'Open your workspace in Antigravity and ask for the skill by name. The singular .agent folder is intentional.',
  },
];

export function linkSkill(agent, skill) {
  const folder = agent.folder;
  const parent = folder.split('/')[0];
  return `(src=node_modules/@firstpick/agent-skills/dist/skills/${skill} && test -f "$src/SKILL.md" && test ! -L ${parent} && test ! -L ${folder} && mkdir -p ${folder} && ln -s "../../$src" ${folder}/)`;
}

export function syncSkill(skill) {
  return `npx --offline skills sync -a ${agents.map(agent => agent.id).join(' ')} --include '@firstpick/agent-skills#${skill}' --no-remote --no-cleanup -y`;
}

export function invocation(agent, skill) {
  const request = portableExamples[skill];
  if (!request) throw Error('Missing portable example for ' + skill);
  const args = portableArguments[skill];
  if (!agent.prefix) return args
    ? `Use the ${skill} skill with this exact input.\n${args}`
    : `Use the ${skill} skill. ${request}`;
  return `${agent.prefix}${skill} ${args ?? request}`;
}
