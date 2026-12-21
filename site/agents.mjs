import { portableExamples, portableArguments } from './portable-examples.mjs';

export const installBundle = 'npm install -D --ignore-scripts skills @firstpick/agent-skills';

export const agents = [
  {
    id: 'codex', name: 'Codex', prefix: '$', folder: '.codex/skills',
    discovery: 'Codex CLI',
    docs: 'https://developers.openai.com/codex/skills/',
    support: 'Codex CLI found the skill in a trusted Git repository. Other Codex clients may require the shared folder.',
    intro: 'Trace how an offline app handles duplicate imports and who owns each batch in Codex. Link Architecture Review into your project and call it with $architecture-review.',
    start: 'architecture-review',
    next: ['repo-explorer', 'test-plan-generator', 'code-quality'],
    tip: 'Start a fresh Codex session in this project and type $ to look for architecture-review. If it\'s missing, check that Codex opened the same trusted Git repository.',
  },
  {
    id: 'claude-code', name: 'Claude Code', prefix: '/', folder: '.claude/skills',
    discovery: 'Claude Code',
    sharedFolder: '.claude/skills',
    docs: 'https://code.claude.com/docs/en/skills',
    support: 'Claude Code looks for project skills here. Check for an existing skill with the same name first.',
    intro: 'Review retry logic and simplify cancellation handling in Claude Code with Code Quality. Once the bundle is installed, you can add other skills for PR drafts or test plans.',
    start: 'code-quality',
    next: ['pr-writing', 'test-plan-generator', 'architecture-review'],
    tip: 'Open Claude Code in this project and type / to look for code-quality. If that name is already taken, check where the existing copy lives before adding another link.',
  },
  {
    id: 'antigravity', name: 'Antigravity', folder: '.agent/skills',
    discovery: 'Antigravity CLI',
    docs: 'https://antigravity.google/docs/skills/',
    support: 'Antigravity CLI reads both .agent/skills and .agents/skills. Use one folder to avoid duplicate entries.',
    intro: 'Plan a cinema booking screen in Antigravity with Frontend Design before changing any files. Ask it to keep seats and prices visible on both phones and desktops.',
    start: 'frontend-design',
    next: ['ui-comparison', 'desktop-visual-design', 'acceptance-tester'],
    tip: 'Open the project in Antigravity and look for frontend-design. In previous Linux checks, Antigravity CLI listed it from both .agent/skills and .agents/skills, so pick one folder to avoid duplicates.',
  },
  {
    id: 'github-copilot', name: 'GitHub Copilot', folder: '.github/skills',
    docs: 'https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills',
    support: 'Copilot CLI also reads project skills from .agents/skills and .claude/skills. Check those folders for an existing copy.',
    intro: 'Compare the retry rules from a GitHub issue with the code and tests on your branch. Point GitHub Copilot to the issue or paste the rules so Spec vs Impl Checker can flag gaps.',
    start: 'spec-vs-impl-checker',
    next: ['test-plan-generator', 'code-quality', 'pr-writing'],
    tip: 'Run copilot skill list from the repository root and check that spec-vs-impl-checker appears in the output.',
  },
  {
    id: 'cursor', name: 'Cursor', prefix: '/', folder: '.cursor/skills',
    docs: 'https://docs.grok.com/build/agents-window/skills',
    support: 'The Grok Build Agents Window (formerly Cursor) reads project skills from .cursor/skills and .agents/skills. Grok Build CLI uses .grok/skills.',
    intro: 'Check whether your installed Vite version supports a build option before editing the config. In the Grok Build Agents Window, point version-aware-docs at the config file.',
    start: 'version-aware-docs',
    next: ['repo-explorer', 'code-quality', 'architecture-review'],
    tip: 'Open the project in the Grok Build Agents Window and type / to check for version-aware-docs.',
  },
  {
    id: 'opencode', name: 'OpenCode', folder: '.opencode/skills',
    docs: 'https://opencode.ai/docs/skills/',
    support: 'OpenCode also checks .agents/skills and .claude/skills in the current directory and its parents.',
    intro: 'Put a hard limit on a debugging run in OpenCode with bounded-agent-execution. Ask it to trace a missing export across at most five files, stop after ten minutes and report what it found.',
    start: 'bounded-agent-execution',
    next: ['repo-explorer', 'version-aware-docs', 'test-plan-generator'],
    tip: 'If OpenCode loads a copy you didn\'t expect, check parent folders and the skill paths in your OpenCode config.',
  },
  {
    id: 'cline', name: 'Cline', folder: '.cline/skills',
    sharedFolder: '.claude/skills',
    docs: 'https://docs.cline.bot/customization/skills',
    support: 'Cline recommends .cline/skills for workspace skills. It also reads .clinerules/skills and .claude/skills.',
    intro: 'Validate a sample CSV before importing it in Cline with validated-structured-output. Pass in a few rows and have it flag missing titles or copy counts that aren\'t whole numbers.',
    start: 'validated-structured-output',
    next: ['requirements-engineering', 'test-plan-generator', 'acceptance-tester'],
    tip: 'If Cline follows different instructions than your project copy, check your global skills folder. Global skills take priority over project skills in Cline.',
  },
  {
    id: 'kiro-cli', name: 'Kiro CLI', prefix: '/', folder: '.kiro/skills',
    docs: 'https://kiro.dev/docs/cli/skills/',
    support: 'Kiro CLI reads .kiro/skills in trusted workspaces.',
    intro: 'Draft interview questions in Kiro CLI before building an Excel export for accounting. Start with requirements-engineering to find out why the team needs open invoices exported.',
    start: 'requirements-engineering',
    next: ['feature-development-workflow', 'spec-vs-impl-checker', 'test-plan-generator'],
    tip: 'Try Kiro\'s default agent first. If you use a custom Kiro agent, add the skill to its resources list.',
  },
  {
    id: 'qwen-code', name: 'Qwen Code', prefix: '/', folder: '.qwen/skills',
    docs: 'https://qwenlm.github.io/qwen-code-docs/en/users/features/skills/',
    support: 'Qwen Code prefers .qwen/skills when a skill with the same name also exists in .agents/skills.',
    intro: 'Find out where a slow CSV import spends its time in Qwen Code. Share the profile with Performance Boost and include the row count and total runtime.',
    start: 'performance-boost',
    next: ['architecture-review', 'code-quality', 'test-plan-generator'],
    tip: 'Open the project in normal mode and check /skills. Bare mode skips project skills.',
  },
  {
    id: 'grok', name: 'Grok Build CLI', prefix: '/', folder: '.grok/skills',
    needsProjectLink: true,
    docs: 'https://docs.grok.com/build/features/skills-plugins-marketplaces',
    support: 'Use .grok/skills for the Terminal UI. The project’s .agents/skills folder works in the Agents Window and is outside the CLI’s default search paths.',
    intro: 'See what still needs proof before a release in Grok Build CLI. Give Acceptance Tester your release checklist and latest test results to flag missing evidence.',
    start: 'acceptance-tester',
    next: ['spec-vs-impl-checker', 'test-plan-generator', 'pr-writing'],
    tip: 'Open /skills in the Terminal UI and check that acceptance-tester appears for this project.',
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
