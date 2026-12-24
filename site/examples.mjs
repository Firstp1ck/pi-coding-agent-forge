export const examples = {
  'agent-skills': [
    'npx --offline firstpick-skills --show architecture-review',
    'Read the full workflow before enabling it for your project.',
  ],

  'pi-package-learnings': [
    'Find past fixes for a DHCP lease with no default route.',
    'Check the original notes to see if the fix still applies.',
  ],
  'pi-package-natural-conversation': [
    '/talk status',
    'See whether Pi is listening and check the audio state.',
  ],
  'pi-package-prompts-agent-memory': [
    '/skill:memory-search-context deployment preferences',
    'Check the sources and confidence behind each preference.',
  ],
  'pi-package-prompts-code-workflows': [
    '/skill:test-audit src/storage.ts',
    'Find gaps in storage tests and see which checks take longest.',
  ],
  'pi-package-prompts-git-pr': [
    '/skill:git-staged-msg en auto',
    'Review short and long commit drafts in dev/COMMIT.',
  ],
  'pi-package-prompts-release-docs': [
    '/skill:summary',
    'Catch up on recent commits, changed files and open risks.',
  ],
  'pi-package-questionnaire': [
    'Ask me to choose one or more of Dev, Staging and Production.',
    'Select several deployment targets in one question.',
  ],
  'pi-package-remote-webui': [
    '/remote status',
    'Check LAN access and PIN protection for the Web UI.',
  ],
  'pi-package-skill-lifecycle': [
    'Which of my skills overlap or look outdated?',
    'Review duplicates and cleanup options before making changes.',
  ],
  'pi-package-themes-bundle': [
    '/settings',
    'Choose a terminal palette such as Tokyo Night or Nord.',
  ],
  'pi-package-writer': [
    '/writer continue',
    'Pick up your draft at the last saved writing checkpoint.',
  ],

  'pi-extension-anthropic-auth-recovery': [
    'Help me review this Anthropic compatibility error.',
    'For supported errors, another model can draft a recovery plan.',
  ],
  'pi-extension-archwiki-local': [
    '/archwiki-status',
    'Check the local ArchWiki version, page count and cache age.',
  ],
  'pi-extension-aur-review': [
    '/aur-review',
    'Inspect the working tree and comment on that exact snapshot.',
  ],
  'pi-extension-brave-search': [
    'Use Brave Search to find the official Node.js release notes.',
    'Open the search results to check release dates and versions.',
  ],
  'pi-extension-cd': [
    '/cd ../my-app',
    'Continue the conversation in a new session under my-app.',
  ],
  'pi-extension-codex-fast-mode': [
    '/fast-mode status',
    'Check the speed preference for this session branch.',
  ],
  'pi-extension-conditional-system-prompts': [
    'Plan a build for my current operating system.',
    'On Windows, Pi includes your configured Windows guidance.',
  ],
  'pi-extension-cursor-composer': [
    '/cursor-composer-models',
    'See which Cursor models are available for your next task.',
  ],
  'pi-extension-docx': [
    'Stage a copy of report.docx with Draft changed to Reviewed.',
    'Check the diff and layout before saving a new copy.',
  ],
  'pi-extension-feature-system-prompt': [
    'Add a command that copies the current selection.',
    'Pi prompts the agent to read the feature workflow first.',
  ],
  'pi-extension-fish-user-bash': [
    '/user-bash-shell',
    'Check which Fish executable handles your ! and !! commands.',
  ],
  'pi-extension-grill-me': [
    '/grill-me Add offline synchronization to the desktop app',
    'Work through open decisions in short rounds of questions.',
  ],
  'pi-extension-hyprland-wiki-local': [
    'How do I set a different scale for my second monitor?',
    'Read the relevant monitor settings in the local Hyprland Wiki.',
  ],
  'pi-extension-image-generation': [
    'Generate a watercolor of a paper boat. Let me pick the model.',
    'Choose a model and review the prompt before spending credits.',
  ],
  'pi-extension-loop-guard': [
    'Find out why the nightly backup fails.',
    'A local model that repeats itself continues from its notes.',
  ],
  'pi-extension-model-research': [
    '/model-research',
    'Compare two models by task and check the evidence behind each.',
  ],
  'pi-extension-nixos-wiki-local': [
    'How do I update just one flake input?',
    'See the relevant passage from the local Nix manuals.',
  ],
  'pi-extension-notes': [
    '/note-read backup',
    'Find your Backup plan note by part of its title.',
  ],
  'pi-extension-plan-executor': [
    '/execute-plan',
    'Pick a plan and press v to preview its checklist in Pi.',
  ],
  'pi-extension-plan-mode-toggle': [
    '/plan-mode on',
    'Settle key decisions and review a plan before coding.',
  ],
  'pi-extension-quickshell-wiki-local': [
    'Check the PipeWire binding for a Quickshell volume slider.',
    'Compare the local Quickshell and Qt references by version.',
  ],
  'pi-extension-raspberrypi-wiki-local': [
    'Where does my Raspberry Pi read config.txt at boot?',
    'Find the boot settings for your OS in the local docs.',
  ],
  'pi-extension-release-aur': [
    '/release-aur',
    'Check the package tests and release plan before you approve.',
  ],
  'pi-extension-release-npm': [
    '/release-npm',
    'Select packages to check and review proposed versions.',
  ],
  'pi-extension-review': [
    '/review git',
    'Track line coverage on both sides of the Git diff.',
  ],
  'pi-extension-reverse-last': [
    '/reverse-last',
    'In Pi\'s terminal, check the edits and press Escape to cancel.',
  ],
  'pi-extension-small-modal-reliability': [
    '/reliability approval status',
    'See which actions still need your one-time approval.',
  ],
  'pi-extension-subagent-minimum-fanout': [
    'Have two independent reviewers check this change.',
    'Pi prompts the agent to use different providers if available.',
  ],
  'pi-extension-tech-news': [
    '/news reddit 20 hot',
    'Browse up to 20 trending tech stories from Reddit.',
  ],
  'pi-extension-upgrade-extensions': [
    '/extensions-update',
    'Review available updates and press Escape to cancel.',
  ],
  'pi-extension-wiki-tools': [
    '/wiki-templates',
    'Compare templates for a new local docs search tool.',
  ],
  'pi-extension-workbook': [
    'Preview corrected totals on the Summary sheet.',
    'Check the proposed values and formatting before saving.',
  ],
  'pi-extension-workflows': [
    '/workflow list',
    'Find saved workflows you can run by name.',
  ],

  'pi-skill-acceptance-tester': [
    'Is this release ready against our acceptance criteria?',
    'See what passed, what failed and what still blocks release.',
  ],
  'pi-skill-architecture-review': [
    'How should our offline app handle duplicate lab imports?',
    'Trace who owns each batch and how to recover after a crash.',
  ],
  'pi-skill-backup-manager': [
    'Could I restore my project from these backups today?',
    'Spot what is missing and get a plan for a trial restore.',
  ],
  'pi-skill-bug-reporter': [
    'Turn these notes about a frozen Save button into a bug report.',
    'Get steps to reproduce the freeze and the expected result.',
  ],
  'pi-skill-code-quality': [
    'Can a retry keep an import running after cancellation?',
    'See which code handles retries and how to simplify it.',
  ],
  'pi-skill-code-security': [
    'Check this sign-in change for security bugs and suggest a fix.',
    'See who is affected and how to verify the fix.',
  ],
  'pi-skill-competitor-analysis': [
    'Compare these three tools for our five-person team.',
    'Weigh cost, ease of use and support side by side.',
  ],
  'pi-skill-deep-research': [
    'What do developers criticize most about the GitHub CLI?',
    'Follow recurring complaints back to firsthand discussions.',
  ],
  'pi-skill-deployment-automation': [
    'Plan a rollout with a way back if health checks fail.',
    'See when to pause and how to restore the previous version.',
  ],
  'pi-skill-desktop-visual-design': [
    'Match this Quickshell battery popup to my desktop.',
    'Review the popup in light and dark modes with keyboard focus.',
  ],
  'pi-skill-discover-software': [
    'Find open-source budgeting apps that work locally on Linux.',
    'Browse a ranked gallery with screenshots and license details.',
  ],
  'pi-skill-dolt-database-version-control': [
    'Would Dolt fit our staging workflow?',
    'Review migration risks and a plan for a small trial.',
  ],
  'pi-skill-feature-development-workflow': [
    'Add bulk project labels with the same rules as single edits.',
    'Check that viewers still cannot change labels either way.',
  ],
  'pi-skill-frontend-design': [
    'Redesign seat selection and checkout for our cinema.',
    'Try a booking flow that keeps seats and prices in view.',
  ],
  'pi-skill-html-report': [
    'Turn this incident timeline into a report for the team.',
    'Open a single HTML file with evidence, causes and next steps.',
  ],
  'pi-skill-hyprland-quickshell-app': [
    'Build a wallpaper app with hyprpaper in my Waybar design.',
    'Review the plan, the code and the running app before handover.',
  ],
  'pi-skill-lab-qc-presentation-theme': [
    'Turn these quality control results into slides for the lab.',
    'Present trends, limits and follow-up actions in a browser.',
  ],
  'pi-skill-network-diagnostics': [
    'Explain why DNS worked but the connection failed in this log.',
    'See what the log confirms and what still needs checking.',
  ],
  'pi-skill-paper-summarizer': [
    'Summarize this paper for our engineering team.',
    'See the main findings alongside the limits of the study.',
  ],
  'pi-skill-patch-md': [
    'Prepare a PATCH.md plan for these changes without applying it.',
    'Review file checks, verification steps and rollback options.',
  ],
  'pi-skill-performance-boost': [
    'Why does importing 500,000 CSV rows take 40 seconds?',
    'Compare fixes against measured time and memory use.',
  ],
  'pi-skill-pr-writing': [
    'Draft a PR for this branch using our template.',
    'Review the title, change summary and any checks still pending.',
  ],
  'pi-skill-project-readme': [
    'Show how to preview a photo rename in our README.',
    'Readers can try the example without changing their photos.',
  ],
  'pi-skill-repo-explorer': [
    'Map the sign-in flow in this repository.',
    'See how the key files and functions fit together.',
  ],
  'pi-skill-requirements-engineering': [
    'Why does accounting need an Excel export of open invoices?',
    'Get a 30-minute interview guide to find the real problem.',
  ],
  'pi-skill-research-orchestration': [
    'Compare SQLite and PostgreSQL for an offline desktop app.',
    'See how each scores against your needs, with sources.',
  ],
  'pi-skill-review-extended': [
    'Test an interrupted stock receipt with disposable records.',
    'Check the saved quantity after reopening the receipt.',
  ],
  'pi-skill-rust-rewrite': [
    'Should we port this C++ parser to Rust?',
    'Review ownership risks and a plan to compare both parsers.',
  ],
  'pi-skill-sailfishos': [
    'Is curl available in my configured Sailfish repositories?',
    'Tell a missing package apart from a failed repo lookup.',
  ],
  'pi-skill-server-audit': [
    'Prioritize the fixes in this server access report.',
    'See which fixes matter most and how to confirm each one.',
  ],
  'pi-skill-shoo-auth': [
    'Document how Shoo handles Google sign-in in this app.',
    'Trace the callback through server-side identity checks.',
  ],
  'pi-skill-spec-vs-impl-checker': [
    'Does this branch meet the retry rules in issue #42?',
    'Match each rule to code and flag any unverified behavior.',
  ],
  'pi-skill-stop-slop': [
    'Evaluate this launch draft without editing it.',
    'See repeated phrases by line and scores in eight categories.',
  ],
  'pi-skill-subagent-governance': [
    'Plan this migration across two workers in separate worktrees.',
    'Define who owns each change and what each handoff must prove.',
  ],
  'pi-skill-t3-environment-setup': [
    'Review my saved T3 setup before any changes.',
    'Check T3 and Tailscale versions and flag missing components.',
  ],
  'pi-skill-tauri-django-react': [
    'Why does sign-in work in the browser but fail on desktop?',
    'Compare startup and connection settings across both builds.',
  ],
  'pi-skill-tech-debt-tracker': [
    'Turn these maintenance issues into a cleanup backlog.',
    'Rank fixes by impact, effort and what needs to happen first.',
  ],
  'pi-skill-test-plan-generator': [
    'Plan tests for this cancellation fix using the issue and diff.',
    'See expected outcomes, test priorities and gaps in coverage.',
  ],
  'pi-skill-ui-comparison': [
    'Compare Dispatch with the template on desktop and phone.',
    'Browse both themes side by side in an offline gallery.',
  ],
  'pi-skill-unslop': [
    'Cut the sales pitch from our README and keep commands exact.',
    'Get a shorter introduction with a summary of the edits.',
  ],
  'pi-skill-vulnerability-scanner': [
    'Prioritize updates from this dependency report.',
    'See which versions are affected and what to update first.',
  ],
};
