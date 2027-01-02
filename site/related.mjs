// Two or three tools per page: used together, the next step of the same task, or an alternative.
// Each pick is the directory of the tool and a reason its README supports.
export const relatedTools = {
  'pi-package-webui': [
    ['pi-package-remote-webui', 'Open the Web UI from your phone on a trusted network.'],
    ['pi-extension-git-guided-workflow', 'Stage, commit and push from the Web UI step by step.'],
    ['pi-package-qt-webui', 'Use a desktop window on Linux instead of the browser.'],
  ],
  'pi-extension-grill-me': [
    ['pi-extension-plan-mode-toggle', 'Turn the settled decisions into a plan before Pi writes code.'],
    ['pi-skill-requirements-engineering', 'Write requirements when other people need to agree on them.'],
  ],
  'pi-skill-frontend-design': [
    ['pi-skill-ui-comparison', 'Compare the page before and after, on desktop and phone.'],
    ['pi-skill-review-extended', 'Test the finished interface, including wrong turns and recovery.'],
  ],
  'agent-skills': [
    ['pi-skill-architecture-review', 'A skill from this bundle that reviews or plans a system design.'],
    ['pi-package-prompts-git-pr', 'Skills from this bundle for commit messages and pull requests.'],
  ],
  'pi-extension-docx': [
    ['pi-extension-workbook', 'Inspect and edit Excel files with similar checks.'],
    ['pi-skill-unslop', 'Make the text of a document sound natural.'],
  ],
  'pi-package-learnings': [
    ['pi-extension-notes', 'Keep short notes that aren’t about a fix.'],
    ['pi-package-prompts-agent-memory', 'Search and tidy what your agent remembers long term.'],
  ],
  'pi-skill-acceptance-tester': [
    ['pi-skill-spec-vs-impl-checker', 'Trace each written requirement to the code.'],
    ['pi-skill-test-plan-generator', 'Plan the tests that close the gaps in the evidence.'],
  ],
  'pi-package-prompts-agent-memory': [
    ['pi-extension-notes', 'Create and edit local notes yourself inside Pi.'],
    ['pi-package-learnings', 'Keep verified fixes in a searchable archive.'],
  ],
  'pi-extension-anthropic-auth-recovery': [
    ['pi-package-learnings', 'Save a recovery that worked, so you find it next time.'],
    ['pi-skill-patch-md', 'Package a code change with checksum checks and a rollback.'],
  ],
  'pi-skill-architecture-review': [
    ['pi-skill-repo-explorer', 'Map an unfamiliar codebase before you review its design.'],
    ['pi-skill-code-quality', 'Refactor the code once the module boundaries are settled.'],
  ],
  'pi-extension-archwiki-local': [
    ['pi-extension-hyprland-wiki-local', 'Search the Hyprland Wiki the same way.'],
    ['pi-extension-release-aur', 'Check and publish your own AUR packages.'],
  ],
  'pi-skill-backup-manager': [
    ['pi-skill-deployment-automation', 'Plan an upgrade with a way back.'],
    ['pi-skill-server-audit', 'Check the security of the server you back up.'],
  ],
  'pi-extension-bang-command-autocomplete': [
    ['pi-extension-fish-user-bash', 'Run the commands you type after ! in Fish.'],
    ['pi-extension-cd', 'Change to another project folder without leaving Pi.'],
  ],
  'pi-extension-brave-search': [
    ['pi-skill-deep-research', 'Compare user reports and studies instead of single results.'],
    ['pi-extension-tech-news', 'Browse tech and security news by source or topic.'],
  ],
  'pi-extension-btw': [
    ['pi-extension-notes', 'Keep a useful answer as a local note.'],
    ['pi-package-webui', 'Ask side questions in the browser too.'],
  ],
  'pi-skill-bug-reporter': [
    ['pi-package-prompts-code-workflows', 'Investigate and fix the issue you reported.'],
    ['pi-skill-test-plan-generator', 'Plan the tests that keep the bug from coming back.'],
  ],
  'pi-extension-cd': [
    ['pi-extension-git-footer-status', 'See the Git branch and changes of the folder you are in.'],
    ['pi-extension-bang-command-autocomplete', 'Complete shell commands after ! as you type.'],
  ],
  'pi-skill-code-quality': [
    ['pi-skill-tech-debt-tracker', 'Decide which cleanup is worth doing first.'],
    ['pi-skill-architecture-review', 'Look at module boundaries when changes keep spreading.'],
  ],
  'pi-skill-code-security': [
    ['pi-skill-vulnerability-scanner', 'Check exact package versions for known vulnerabilities.'],
    ['pi-skill-server-audit', 'Audit the Linux server the code runs on.'],
  ],
  'pi-package-prompts-code-workflows': [
    ['pi-package-prompts-git-pr', 'Write the commit message and pull request afterwards.'],
    ['pi-skill-feature-development-workflow', 'Plan a larger feature before you build it.'],
  ],
  'pi-extension-codex-fast-mode': [
    ['pi-extension-git-footer-status', 'See the fast mode setting and your remaining usage in the footer.'],
    ['pi-extension-stats', 'Follow token use and cost over time.'],
  ],
  'pi-skill-competitor-analysis': [
    ['pi-skill-discover-software', 'Find lesser-known open-source candidates first.'],
    ['pi-skill-deep-research', 'Learn what users praise and complain about.'],
  ],
  'pi-extension-conditional-system-prompts': [
    ['pi-extension-feature-system-prompt', 'Have the agent read a workflow only for feature requests.'],
    ['pi-skill-subagent-governance', 'The delegation rules this extension tells your agent to read.'],
  ],
  'pi-extension-cursor-composer': [
    ['pi-skill-subagent-governance', 'Set scope and review rules before you delegate a task.'],
    ['pi-extension-model-research', 'Compare Composer with another model before you choose.'],
  ],
  'pi-skill-deep-research': [
    ['pi-skill-paper-summarizer', 'Read a single study in depth.'],
    ['pi-skill-research-orchestration', 'Answer engineering questions and compare libraries instead.'],
    ['pi-extension-brave-search', 'Give Pi a web search.'],
  ],
  'pi-skill-deployment-automation': [
    ['pi-skill-backup-manager', 'Check that you can restore your data before you deploy.'],
    ['pi-skill-vulnerability-scanner', 'Check container images for known vulnerabilities.'],
  ],
  'pi-skill-desktop-visual-design': [
    ['pi-extension-quickshell-wiki-local', 'Look up Quickshell and Qt types offline while you build.'],
    ['pi-skill-hyprland-quickshell-app', 'Build a whole Quickshell app for Hyprland, with a review.'],
  ],
  'pi-extension-review': [
    ['pi-extension-aur-review', 'Review the diff yourself and record your approval.'],
    ['pi-package-prompts-code-workflows', 'Start a code review as a skill, without coverage reports.'],
  ],
  'pi-skill-discover-software': [
    ['pi-skill-competitor-analysis', 'Compare the apps you found on clear criteria.'],
    ['pi-skill-deep-research', 'Read what users say about a candidate.'],
  ],
  'pi-skill-dolt-database-version-control': [
    ['pi-skill-backup-manager', 'Test a restore before you change a database.'],
    ['pi-skill-research-orchestration', 'Score Dolt against other databases for your use case.'],
  ],
  'pi-skill-explainer-video': [
    ['pi-skill-project-readme', 'Write the README that the clip goes into.'],
    ['pi-package-prompts-release-docs', 'Draft the release notes or announcement for it.'],
  ],
  'pi-skill-review-extended': [
    ['pi-skill-bug-reporter', 'Write up a failure so that a maintainer can reproduce it.'],
    ['pi-skill-ui-comparison', 'Compare the interface before and after a fix.'],
  ],
  'pi-skill-feature-development-workflow': [
    ['pi-extension-feature-system-prompt', 'Have the agent read this workflow for feature requests.'],
    ['pi-skill-requirements-engineering', 'Settle what people need before you plan the feature.'],
    ['pi-skill-acceptance-tester', 'Check the finished feature before you release it.'],
  ],
  'pi-extension-feature-system-prompt': [
    ['pi-skill-feature-development-workflow', 'The workflow the agent is asked to read. You need to install it too.'],
    ['pi-extension-conditional-system-prompts', 'Load guidance by operating system, provider and tools.'],
  ],
  'pi-extension-fish-user-bash': [
    ['pi-extension-bang-command-autocomplete', 'Complete commands after ! as you type.'],
    ['pi-extension-cd', 'Jump between project folders with history and aliases.'],
  ],
  'pi-package-prompts-git-pr': [
    ['pi-skill-pr-writing', 'Write a pull request text around evidence and limits.'],
    ['pi-extension-git-guided-workflow', 'Commit and push step by step, with confirmation.'],
  ],
  'pi-extension-git-footer-status': [
    ['pi-extension-stats', 'See token and cost history beyond the current session.'],
    ['pi-extension-git-guided-workflow', 'Commit and push the changes the footer shows.'],
  ],
  'pi-extension-git-guided-workflow': [
    ['pi-extension-aur-review', 'Approve the exact staged changes before you commit.'],
    ['pi-package-prompts-git-pr', 'Review branches and apply pull request suggestions.'],
    ['pi-package-webui', 'Run the same guided steps in the browser.'],
  ],
  'pi-skill-html-report': [
    ['pi-skill-research-orchestration', 'Collect cited sources for the report first.'],
    ['pi-skill-lab-qc-presentation-theme', 'Present quality-control results as slides instead.'],
  ],
  'pi-skill-hyprland-quickshell-app': [
    ['pi-extension-quickshell-wiki-local', 'Let the agent check Quickshell and Qt details offline.'],
    ['pi-extension-hyprland-wiki-local', 'Let the agent check Hyprland settings offline.'],
  ],
  'pi-extension-hyprland-wiki-local': [
    ['pi-extension-quickshell-wiki-local', 'Look up Quickshell for your own panels and widgets.'],
    ['pi-extension-archwiki-local', 'Search the ArchWiki for the system below the desktop.'],
  ],
  'pi-extension-image-generation': [
    ['pi-package-writer', 'Write the story or manga script behind the pictures.'],
    ['pi-skill-frontend-design', 'Design the web page that shows your images.'],
  ],
  'pi-skill-lab-qc-presentation-theme': [
    ['pi-extension-workbook', 'Inspect the Excel file with your results first.'],
    ['pi-skill-html-report', 'Write a report to read instead of slides.'],
  ],
  'pi-extension-loop-guard': [
    ['pi-extension-small-modal-reliability', 'Limit repeated actions and scope for small models too.'],
    ['pi-extension-conditional-system-prompts', 'Give local models your own extra guidance.'],
  ],
  'pi-extension-aur-review': [
    ['pi-extension-git-guided-workflow', 'Commit and push the changes you approved.'],
    ['pi-extension-review', 'Let an agent review and track which lines it read.'],
  ],
  'pi-extension-model-research': [
    ['pi-extension-brave-search', 'Adds the web search that model research needs in Pi.'],
    ['pi-skill-research-orchestration', 'Compare libraries, databases or tools instead of models.'],
  ],
  'pi-package-natural-conversation': [
    ['pi-package-webui', 'Use voice features in the browser instead of the terminal.'],
    ['pi-extension-btw', 'Type a quick side question without leaving your task.'],
  ],
  'pi-skill-network-diagnostics': [
    ['pi-skill-server-audit', 'Check open ports and the firewall of a server you can reach.'],
    ['pi-skill-deployment-automation', 'Fix a service whose deployment failed.'],
  ],
  'pi-extension-nixos-wiki-local': [
    ['pi-extension-wiki-tools', 'Build the same kind of search for other documentation.'],
    ['pi-extension-hyprland-wiki-local', 'Search the Hyprland Wiki the same way.'],
  ],
  'pi-extension-notes': [
    ['pi-package-learnings', 'Keep verified fixes in their own searchable archive.'],
    ['pi-package-prompts-agent-memory', 'Let your agent search and tidy long-term notes.'],
  ],
  'pi-skill-paper-summarizer': [
    ['pi-skill-deep-research', 'Check a claim against several studies.'],
    ['pi-skill-html-report', 'Turn the findings into a report you can share.'],
  ],
  'pi-skill-patch-md': [
    ['pi-extension-review', 'Review a change before you package it as a patch.'],
    ['pi-skill-acceptance-tester', 'Check the patched result against your requirements.'],
  ],
  'pi-skill-performance-boost': [
    ['pi-skill-code-quality', 'Clean up the code without changing what it does.'],
    ['pi-skill-rust-rewrite', 'Assess a Rust rewrite when tuning isn’t enough.'],
  ],
  'pi-extension-plan-executor': [
    ['pi-extension-plan-mode-toggle', 'Write and check the plan first.'],
    ['pi-extension-todo-progress', 'Follow smaller tasks with a live checklist.'],
  ],
  'pi-extension-plan-mode-toggle': [
    ['pi-extension-plan-executor', 'Work through a saved plan item by item.'],
    ['pi-extension-grill-me', 'Question an idea before you plan it.'],
  ],
  'pi-skill-pr-writing': [
    ['pi-package-prompts-git-pr', 'Add skills for commit messages, branch names and reviews.'],
    ['pi-skill-unslop', 'Clean up the wording afterwards.'],
  ],
  'pi-skill-project-readme': [
    ['pi-package-prompts-release-docs', 'Update the README and release notes after a change.'],
    ['pi-skill-unslop', 'Remove formulaic wording from the text.'],
    ['pi-skill-explainer-video', 'Add a short video walkthrough of your app.'],
  ],
  'pi-package-qt-webui': [
    ['pi-package-webui', 'Use Pi in the browser instead of a desktop window.'],
    ['pi-extension-quickshell-wiki-local', 'Look up Quickshell and Qt, which this window is built with.'],
  ],
  'pi-package-questionnaire': [
    ['pi-extension-grill-me', 'Answer a whole interview about an idea in this format.'],
    ['pi-package-webui', 'Answer with buttons in the browser.'],
    ['pi-roam-questionnaire', 'Get questionnaires in Pi Roam instead.'],
  ],
  'pi-extension-quickshell-wiki-local': [
    ['pi-skill-desktop-visual-design', 'Match your widget to the theme of your desktop.'],
    ['pi-skill-hyprland-quickshell-app', 'Plan, build and review a Quickshell app for Hyprland.'],
  ],
  'pi-extension-raspberrypi-wiki-local': [
    ['pi-skill-network-diagnostics', 'Find out why your Pi can’t be reached.'],
    ['pi-extension-wiki-tools', 'Build the same kind of search for other documentation.'],
  ],
  'pi-package-prompts-release-docs': [
    ['pi-extension-release-npm', 'Check and publish the npm packages you announce.'],
    ['pi-skill-project-readme', 'Write or restructure a README from verified commands.'],
  ],
  'pi-extension-release-aur': [
    ['pi-extension-aur-review', 'Review the exact packaging changes yourself.'],
    ['pi-extension-archwiki-local', 'Look up Arch documentation offline.'],
  ],
  'pi-extension-release-npm': [
    ['pi-package-prompts-release-docs', 'Draft the release notes for the new versions.'],
    ['pi-skill-acceptance-tester', 'Check that the work is ready before you publish.'],
  ],
  'pi-package-remote-webui': [
    ['pi-package-webui', 'The browser interface that you share with your phone.'],
    ['pi-skill-network-diagnostics', 'Find out why a device can’t reach it.'],
  ],
  'pi-skill-repo-explorer': [
    ['pi-skill-architecture-review', 'Review the design once you know your way around.'],
    ['pi-skill-tech-debt-tracker', 'Collect and rank the problems you find.'],
  ],
  'pi-skill-requirements-engineering': [
    ['pi-skill-spec-vs-impl-checker', 'Check later whether the code meets the requirements.'],
    ['pi-extension-grill-me', 'Settle your own design decisions in an interview.'],
  ],
  'pi-skill-research-orchestration': [
    ['pi-skill-deep-research', 'Check scientific claims and collect user reports instead.'],
    ['pi-skill-competitor-analysis', 'Compare products for a market or buying decision.'],
  ],
  'pi-extension-reverse-last': [
    ['pi-extension-safety-guard', 'Get asked before a risky command runs in Pi.'],
    ['pi-extension-review', 'Review the changes before you keep them.'],
  ],
  'pi-skill-rust-rewrite': [
    ['pi-skill-performance-boost', 'Try to speed up the existing code first.'],
    ['pi-skill-spec-vs-impl-checker', 'Compare the new code with its written requirements.'],
  ],
  'pi-extension-safety-guard': [
    ['pi-extension-reverse-last', 'Undo file changes after they happened.'],
    ['pi-extension-tools', 'Turn off tools that Pi shouldn’t use at all.'],
  ],
  'pi-skill-sailfishos': [
    ['pi-skill-network-diagnostics', 'Find out why the phone can’t be reached.'],
    ['pi-skill-t3-environment-setup', 'Run T3 Code on the phone and connect to it.'],
  ],
  'pi-skill-server-audit': [
    ['pi-skill-vulnerability-scanner', 'Check installed versions for known vulnerabilities.'],
    ['pi-skill-network-diagnostics', 'Find the cause when a service can’t be reached.'],
  ],
  'pi-extension-setup-skills': [
    ['pi-extension-tools', 'Choose the tools Pi can use the same way.'],
    ['pi-package-skill-lifecycle', 'Find overlapping skills and draft new ones.'],
  ],
  'pi-skill-shoo-auth': [
    ['pi-skill-code-security', 'Review the sign-in code for security bugs.'],
    ['pi-skill-frontend-design', 'Design the sign-in page and its error states.'],
  ],
  'pi-package-skill-lifecycle': [
    ['pi-extension-setup-skills', 'Turn on the skills you want for a session.'],
    ['agent-skills', 'Use ready-made skills in other coding agents.'],
  ],
  'pi-extension-small-modal-reliability': [
    ['pi-extension-loop-guard', 'Stop a local model that repeats the same text.'],
    ['pi-extension-todo-progress', 'Follow a task with a checklist and a saved goal.'],
  ],
  'pi-skill-spec-vs-impl-checker': [
    ['pi-skill-test-plan-generator', 'Plan tests for behavior that nobody has checked.'],
    ['pi-skill-acceptance-tester', 'Decide whether the work is ready to release.'],
  ],
  'pi-extension-stats': [
    ['pi-extension-git-footer-status', 'See tokens, cost and context while you work.'],
    ['pi-roam-usage', 'See usage of several coding agents in Pi Roam.'],
  ],
  'pi-skill-stop-slop': [
    ['pi-skill-unslop', 'Rewrite the lines this check finds.'],
    ['pi-skill-project-readme', 'Write a README with a clear structure.'],
  ],
  'pi-skill-subagent-governance': [
    ['pi-extension-subagent-minimum-fanout', 'Prefer a different provider for each review.'],
    ['pi-extension-conditional-system-prompts', 'Remind your agent of these rules when it can delegate.'],
  ],
  'pi-extension-subagent-minimum-fanout': [
    ['pi-skill-subagent-governance', 'Divide delegated work without overlapping edits.'],
    ['pi-extension-model-research', 'Compare two models before you pick a reviewer.'],
  ],
  'pi-skill-t3-environment-setup': [
    ['pi-skill-network-diagnostics', 'Find out why a host can’t be reached.'],
    ['pi-skill-server-audit', 'Check SSH and open ports of a Linux host.'],
  ],
  'pi-skill-tauri-django-react': [
    ['pi-skill-desktop-visual-design', 'Match the app to the theme of the desktop.'],
    ['pi-skill-frontend-design', 'Design the React interface and its error states.'],
  ],
  'pi-skill-tech-debt-tracker': [
    ['pi-skill-code-quality', 'Do the cleanup you put first.'],
    ['pi-skill-repo-explorer', 'Map the code that a cleanup touches.'],
  ],
  'pi-extension-tech-news': [
    ['pi-extension-brave-search', 'Search the web for more about a story.'],
    ['pi-skill-vulnerability-scanner', 'Check whether a security report affects your packages.'],
  ],
  'pi-skill-test-plan-generator': [
    ['pi-skill-bug-reporter', 'Report a failed test with steps to reproduce it.'],
    ['pi-skill-acceptance-tester', 'Check the results before you release.'],
  ],
  'pi-package-themes-bundle': [
    ['pi-roam-themes', 'Get the same sixteen themes in Pi Roam.'],
    ['pi-package-webui', 'Use Catppuccin Mocha and Matrix with background images.'],
  ],
  'pi-extension-todo-progress': [
    ['pi-extension-plan-executor', 'Work through a written plan instead.'],
    ['pi-extension-workflows', 'Save a sequence of steps and run it again.'],
  ],
  'pi-extension-tools': [
    ['pi-extension-setup-skills', 'Choose the skills Pi can use the same way.'],
    ['pi-extension-safety-guard', 'Keep a tool on, but get asked before risky commands.'],
  ],
  'pi-skill-ui-comparison': [
    ['pi-skill-frontend-design', 'Fix the layout problems you find.'],
    ['pi-skill-review-extended', 'Test how the interface works, not only how it looks.'],
  ],
  'pi-skill-unslop': [
    ['pi-skill-stop-slop', 'Measure the text before and after the edit.'],
    ['pi-skill-pr-writing', 'Write a pull request with evidence from the start.'],
  ],
  'pi-extension-upgrade-extensions': [
    ['pi-extension-tools', 'Choose which installed tools Pi can use.'],
    ['pi-extension-setup-skills', 'Choose which installed skills Pi can use.'],
  ],
  'pi-skill-vulnerability-scanner': [
    ['pi-skill-code-security', 'Look for security bugs in your own code.'],
    ['pi-skill-deployment-automation', 'Roll out the fixed versions with a way back.'],
  ],
  'pi-extension-wiki-tools': [
    ['pi-extension-archwiki-local', 'Use a ready-made search for the ArchWiki.'],
    ['pi-extension-nixos-wiki-local', 'Use a ready-made search for NixOS and Nix.'],
  ],
  'pi-extension-workbook': [
    ['pi-extension-docx', 'Inspect and edit Word files with similar checks.'],
    ['pi-skill-lab-qc-presentation-theme', 'Turn quality-control data into slides.'],
  ],
  'pi-extension-workflows': [
    ['pi-extension-plan-executor', 'Work through a one-time plan instead.'],
    ['pi-package-prompts-code-workflows', 'Start ready-made skills for reviews and fixes.'],
  ],
  'pi-package-writer': [
    ['pi-skill-unslop', 'Remove formulaic phrasing from a draft.'],
    ['pi-extension-image-generation', 'Create pictures to go with your text.'],
  ],
  'pi-roam-cite': [
    ['pi-roam-message-actions', 'Continue from any answer in a new session.'],
    ['pi-extension-btw', 'Ask side questions in the Pi terminal or Web UI.'],
  ],
  'pi-roam-message-actions': [
    ['pi-roam-cite', 'Quote part of an answer in your next message.'],
    ['pi-roam-overview', 'Create a worktree, which reverting files requires.'],
  ],
  'pi-roam-prompt-rail': [
    ['pi-roam-message-actions', 'Edit an earlier prompt, or fork the session from an answer.'],
    ['pi-roam-thread-sidebar', 'Find the right session in one list first.'],
  ],
  'pi-roam-thread-sidebar': [
    ['pi-roam-session-titles', 'Give new Coding sessions a short, descriptive title.'],
    ['pi-roam-usage', 'See cost, tokens and subscription limits on one page.'],
  ],
  'pi-roam-overview': [
    ['pi-roam-thread-sidebar', 'See your sessions in one list, with status and, where available, branch.'],
    ['pi-roam-usage', 'See cost by day and your current subscription limits.'],
  ],
  'pi-roam-usage': [
    ['pi-roam-overview', 'See what is left of your Claude, Codex or Google AI limits beside the chat.'],
    ['pi-extension-stats', 'See token and cost history in Pi itself.'],
  ],
  'pi-roam-themes': [
    ['pi-package-themes-bundle', 'Use the same sixteen themes in the Pi terminal.'],
    ['pi-package-webui', 'Use the themes you save here as files.'],
  ],
  'pi-roam-people-chat': [
    ['pi-roam-questionnaire', 'Let anyone who can write in the session answer the agent.'],
    ['pi-roam-cite', 'Quote an answer and comment on it for the agent.'],
  ],
  'pi-roam-questionnaire': [
    ['pi-package-questionnaire', 'Get questionnaires in the Pi terminal or OMP instead.'],
    ['pi-roam-people-chat', 'Agree on an answer with the others first.'],
  ],
  'pi-roam-benchmark-guard': [
    ['pi-extension-safety-guard', 'Decide yourself about risky commands in the Pi terminal.'],
    ['pi-extension-small-modal-reliability', 'Confirm writes and shell commands of a smaller model yourself.'],
  ],
  'pi-roam-scoped-models': [
    ['pi-roam-usage', 'See what each model costs you.'],
    ['pi-roam-session-titles', 'Choose which model writes your session titles.'],
  ],
  'pi-roam-session-titles': [
    ['pi-roam-thread-sidebar', 'See the titles in one list, with status and, where available, branch.'],
    ['pi-roam-overview', 'See the branch and changes of the open session.'],
  ],
};
