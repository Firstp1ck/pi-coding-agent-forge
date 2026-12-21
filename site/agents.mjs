import { portableExamples, portableArguments } from './portable-examples.mjs';

export const installBundle = 'npm install -D --ignore-scripts skills @firstpick/agent-skills';

export const agents = [
  {
    id: 'codex', name: 'Codex', prefix: '$', folder: '.codex/skills',
    discovery: 'Codex CLI',
    docs: 'https://developers.openai.com/codex/skills/',
    support: 'Codex CLI found the skill in a trusted Git repository. Other Codex clients may require the shared folder.',
    intro: 'Trace a design decision through a repository with Architecture Review. Add one skill to your project and call it by name in Codex.',
    start: 'architecture-review',
    next: ['repo-explorer', 'test-plan-generator', 'code-quality'],
    tip: 'Type $ in a fresh Codex session and look for the skill in the list. If it’s missing, check that the session is open in the same project.',
  },
  {
    id: 'claude-code', name: 'Claude Code', prefix: '/', folder: '.claude/skills',
    discovery: 'Claude Code',
    sharedFolder: '.claude/skills',
    docs: 'https://code.claude.com/docs/en/skills',
    support: 'Claude Code looks for project skills here. Check for an existing skill with the same name first.',
    intro: 'Review a change before you open a pull request. Start with Code Quality, then use a separate skill to write the PR or check its test coverage.',
    start: 'code-quality',
    next: ['pr-writing', 'test-plan-generator', 'architecture-review'],
    tip: 'Open Claude Code in the project and type / to find the skill. If the name is already in use, check for another copy before enabling it again.',
  },
  {
    id: 'antigravity', name: 'Antigravity', folder: '.agent/skills',
    discovery: 'Antigravity CLI',
    docs: 'https://antigravity.google/docs/skills/',
    support: 'Antigravity CLI reads both .agent/skills and .agents/skills. Use one folder to avoid duplicate entries.',
    intro: 'Use Frontend Design to plan a screen and its interactions in Antigravity. Try a concrete request, then compare the result at desktop and phone sizes.',
    start: 'frontend-design',
    next: ['ui-comparison', 'desktop-visual-design', 'acceptance-tester'],
    tip: 'Open the project in Antigravity and look for frontend-design. In separate Linux checks, Antigravity CLI listed it from both the dedicated and shared folders.',
  },
  {
    id: 'github-copilot', name: 'GitHub Copilot', folder: '.github/skills',
    docs: 'https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills',
    support: 'Copilot CLI also reads project skills from .agents/skills and .claude/skills. Check those folders for an existing copy.',
    intro: 'Check whether a branch meets the retry rules in a GitHub issue. Give Copilot the issue number or paste the rules so it can compare them with the code and tests.',
    start: 'spec-vs-impl-checker',
    next: ['test-plan-generator', 'code-quality', 'pr-writing'],
    tip: 'Run copilot skill list from the repository root and look for spec-vs-impl-checker.',
  },
  {
    id: 'cursor', name: 'Cursor', prefix: '/', folder: '.cursor/skills',
    docs: 'https://docs.grok.com/build/agents-window/skills',
    support: 'The Grok Build Agents Window (formerly Cursor) reads project skills from .cursor/skills and .agents/skills. Grok Build CLI uses .grok/skills.',
    intro: 'Check a Vite build option before editing your config. In the Grok Build Agents Window, point to the option and ask which version of Vite your project uses.',
    start: 'version-aware-docs',
    next: ['repo-explorer', 'code-quality', 'architecture-review'],
    tip: 'Open the project in the Agents Window and type / to look for version-aware-docs.',
  },
  {
    id: 'opencode', name: 'OpenCode', folder: '.opencode/skills',
    docs: 'https://opencode.ai/docs/skills/',
    support: 'OpenCode also checks .agents/skills and .claude/skills in the current directory and its parents.',
    intro: 'Trace a missing export in OpenCode. Give it the failing import and limit the search to five files and ten minutes.',
    start: 'bounded-agent-execution',
    next: ['repo-explorer', 'version-aware-docs', 'test-plan-generator'],
    tip: 'If OpenCode loads an unexpected copy, check parent folders and the skill paths in your OpenCode configuration.',
  },
  {
    id: 'cline', name: 'Cline', folder: '.cline/skills',
    sharedFolder: '.claude/skills',
    docs: 'https://docs.cline.bot/customization/skills',
    support: 'Cline recommends .cline/skills for workspace skills. It also reads .clinerules/skills and .claude/skills.',
    intro: 'Check a sample CSV before importing it. Give Cline a few rows and ask it to flag missing titles or copy counts that aren’t whole numbers.',
    start: 'validated-structured-output',
    next: ['requirements-engineering', 'test-plan-generator', 'acceptance-tester'],
    tip: 'If Cline uses different instructions, check for a global skill with the same name. Global skills take priority in Cline.',
  },
  {
    id: 'kiro-cli', name: 'Kiro CLI', prefix: '/', folder: '.kiro/skills',
    docs: 'https://kiro.dev/docs/cli/skills/',
    support: 'Kiro CLI reads .kiro/skills in trusted workspaces.',
    intro: 'Prepare for a conversation with accounting about an Excel export. Ask Kiro CLI for questions that uncover how the team uses open invoices.',
    start: 'requirements-engineering',
    next: ['feature-development-workflow', 'spec-vs-impl-checker', 'test-plan-generator'],
    tip: 'Try the default agent first. Custom Kiro agents need the skill listed in their resources.',
  },
  {
    id: 'qwen-code', name: 'Qwen Code', prefix: '/', folder: '.qwen/skills',
    docs: 'https://qwenlm.github.io/qwen-code-docs/en/users/features/skills/',
    support: 'Qwen Code prefers .qwen/skills when a skill with the same name also exists in .agents/skills.',
    intro: 'Find out where a slow CSV import spends its time. Share a performance profile with Qwen Code and include the row count and elapsed time.',
    start: 'performance-boost',
    next: ['architecture-review', 'code-quality', 'test-plan-generator'],
    tip: 'Open the project in normal mode and check /skills. Bare mode skips discovery of project skills.',
  },
  {
    id: 'grok', name: 'Grok Build CLI', prefix: '/', folder: '.grok/skills',
    needsProjectLink: true,
    docs: 'https://docs.grok.com/build/features/skills-plugins-marketplaces',
    support: 'Use .grok/skills for the Terminal UI. The project’s .agents/skills folder works in the Agents Window and is outside the CLI’s default search paths.',
    intro: 'Check what still needs proof before a release. Give Grok Build CLI the release checklist and the latest test results to spot gaps.',
    start: 'acceptance-tester',
    next: ['spec-vs-impl-checker', 'test-plan-generator', 'pr-writing'],
    tip: 'Open /skills in the Terminal UI and look for acceptance-tester in the project.',
  },
];

export function linkSkill(agent, skill) {
  const folder = agent.folder;
  const parent = folder.split('/')[0];
  const dest = folder + '/' + skill;
  return `(src=node_modules/@firstpick/agent-skills/dist/skills/${skill} &&
  test -f package.json && test -f "$src/SKILL.md" &&
  test ! -L ${parent} && test ! -L ${folder} &&
  test ! -e ${dest} && test ! -L ${dest} &&
  mkdir -p ${folder} && ln -s "../../$src" ${folder}/)`;
}

export function syncSkill(skill, { dryRun = false } = {}) {
  const targets = agents.filter(agent => !agent.needsProjectLink).map(agent => agent.id);
  return `npx --offline skills sync -a ${targets.join(' ')} --include '@firstpick/agent-skills#${skill}' --symlink --no-remote --no-cleanup --no-gitignore --no-telemetry ${dryRun ? '--dry-run' : '-y'}`;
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
