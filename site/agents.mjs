import { portableExamples, portableArguments } from './portable-examples.mjs';

export const installBundle = 'npm install -D --ignore-scripts skills @firstpick/agent-skills';

export const agents = [
  {
    id: 'codex', name: 'Codex', prefix: '$', folder: '.agents/skills',
    intro: 'Trace a design decision through a repository with Architecture Review. Add one skill to your project and call it by name in Codex.',
    start: 'architecture-review',
    next: ['repo-explorer', 'test-plan-generator', 'code-quality'],
    tip: 'Type $ in a fresh Codex session and look for the skill in the list. If it’s missing, check that the session is open in the same project.',
  },
  {
    id: 'claude-code', name: 'Claude Code', prefix: '/', folder: '.claude/skills',
    intro: 'Review a change before you open a pull request. Start with Code Quality, then use a separate skill to write the PR or check its test coverage.',
    start: 'code-quality',
    next: ['pr-writing', 'test-plan-generator', 'architecture-review'],
    tip: 'Open Claude Code in the project and type / to find the skill. If the name is already in use, check for another copy before enabling it again.',
  },
  {
    id: 'antigravity', name: 'Antigravity', folder: '.agents/skills',
    intro: 'Use Frontend Design to plan a screen and its interactions in Antigravity. Try a concrete request, then compare the result at desktop and phone sizes.',
    start: 'frontend-design',
    next: ['ui-comparison', 'desktop-visual-design', 'acceptance-tester'],
    tip: 'Check the skill folder in your workspace, then ask for the skill by name. The installer was tested locally. Confirm that your Antigravity client discovers the skill before relying on it.',
  },
];

export function syncSkill(agent, skill) {
  return `npx --offline skills sync -a ${agent.id} --include '@firstpick/agent-skills#${skill}' --no-remote --no-cleanup -y`;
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
