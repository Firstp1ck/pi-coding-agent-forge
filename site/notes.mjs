import { createHash } from 'node:crypto';

const key = Symbol('always visible in the warning');
const tip = Symbol('neutral, listed under "Good to know"');

// One item per note, in README order: key, tip, or the heading of a folded note.
// Use tip only for the style, scope or quality of the result. Files, commands,
// access, credentials, cost, private data and outside services stay in the warning.
// The fingerprint ties the list to the text someone read and classified.
export const noteHeadings = {
  'pi-package-webui': ['bb513ba6', 'AI title suggestions', 'Deleting conversations', 'Shared sidebar and workspaces', 'Access from other devices'],
  'pi-extension-grill-me': ['08b835c3', 'Where it works', 'Who picks the questions', key],
  'pi-skill-frontend-design': ['62c60839', 'Assumptions and open decisions', key, 'Tools it depends on'],
  'agent-skills': ['93e1d40d', key, 'What the bundle leaves out'],
  'pi-extension-docx': ['de93a64b', 'Required software', key],
  'pi-package-learnings': ['55f83183', 'Shared archive and paths', key],
  'pi-skill-acceptance-tester': ['8d62f677', tip],
  'pi-extension-btw': ['cba71cf2', key, 'OMP support'],
  'pi-skill-bug-reporter': ['b29487d9', key, tip],
  'pi-extension-cd': ['cd4f1d40', key, 'OMP limits'],
  'pi-skill-code-quality': ['49eafb71', key, 'The optional scanner'],
  'pi-skill-code-security': ['b267efcd', 'The secret check', key],
  'pi-package-prompts-code-workflows': ['e0f8512f', key, key, 'How fix checks its work', 'Audits and model choice', 'Where performance-boost went'],
  'pi-extension-codex-fast-mode': ['90d5a9c3', key, 'When to change speed'],
  'pi-skill-competitor-analysis': ['4b357282', key],
  'pi-extension-conditional-system-prompts': ['64f1c8e6', 'Required files and skills', key],
  'pi-extension-review': ['69756982', key, 'Limits of the isolation', 'What coverage proves'],
  'pi-skill-explainer-video': ['794250fd', 'Recreated screens and rendering', key],
  'pi-extension-feature-system-prompt': ['f4c31fa4', 'Required skill', key],
  'pi-package-prompts-git-pr': ['52505679', key, 'What reaches your model provider'],
  'pi-extension-git-guided-workflow': ['8b955deb', key, 'Git sign-in', key, 'Request count and cost', 'Generation limits and formatting', 'Hooks and uncertain pushes'],
  'pi-skill-html-report': ['0caee208', tip],
  'pi-skill-hyprland-quickshell-app': ['2a7c93e0', 'Required software and models', 'Length of a full run', key, 'Changes to your live setup'],
  'pi-extension-hyprland-wiki-local': ['b869ff40', 'Download and updates', key],
  'pi-extension-image-generation': ['b9a1e9c4', key, 'Prompts and previews in history', 'API keys and project profiles', 'Supported image formats', 'Cancelled and failed requests'],
  'pi-extension-loop-guard': ['927b0ad0', key, 'Paused goals'],
  'pi-extension-model-research': ['ebc77d1b', 'Required versions and tools', key, 'Unverified sources and claims', key],
  'pi-skill-network-diagnostics': ['275fe324', 'What the probe does', key],
  'pi-extension-notes': ['0cb71c80', 'Shared notes folder', key, 'Removed rules can linger'],
  'pi-skill-project-readme': ['8eadb8b2', key, 'Diagrams and screenshots'],
  'pi-package-qt-webui': ['d156debb', 'Required software', key, 'Theme selection'],
  'pi-package-questionnaire': ['0f0a404d', key, 'OMP browser support'],
  'pi-extension-quickshell-wiki-local': ['5ab8892f', 'Newer docs than your install', 'What the collection leaves out', key],
  'pi-extension-release-npm': ['5ffc753a', key, key],
  'pi-package-remote-webui': ['6b32cc38', 'Versions and separate browser conversations', key],
  'pi-skill-requirements-engineering': ['0f885f46', 'Who approves requirements', key],
  'pi-extension-reverse-last': ['a23d7583', key, key],
  'pi-extension-safety-guard': ['93dd3826', 'Automatic review', 'Existing directory approvals', key, 'Commands without a prompt', 'Protected files and links', 'Wrapped and piped commands', key],
  'pi-skill-server-audit': ['6591028e', key, key],
  'pi-extension-setup-skills': ['42a6e4e5', 'Skills listed in OMP', 'Supported sessions', key],
  'pi-package-skill-lifecycle': ['a27e775e', key, key],
  'pi-extension-small-modal-reliability': ['d92f5f3d', key, key, 'Recovering a paused checkpoint', 'Advisor calls and budgets'],
  'pi-skill-stop-slop': ['5f29f310', tip, key],
  'pi-skill-tauri-django-react': ['19e002f3', tip, 'What new projects include', key],
  'pi-skill-tech-debt-tracker': ['9bec47b7', tip, key],
  'pi-skill-test-plan-generator': ['ec92a448', tip],
  'pi-extension-todo-progress': ['b30e0b16', key, 'What it cannot prove'],
  'pi-extension-tools': ['8cb2673f', key, 'Differences in OMP', 'The /tools command'],
  'pi-skill-unslop': ['879f1d35', 'What the edit leaves alone', tip, tip, key],
  'pi-extension-upgrade-extensions': ['845c8a06', key, 'Supported package sources'],
  'pi-extension-workbook': ['8213ffe0', key, 'Permission shared with OMP', 'Where edits are saved', 'Workbooks it refuses', 'Changes outside the macro', 'Digital signatures', 'Not tested in Excel'],
  'pi-extension-workflows': ['320d155a', key, key],
  'pi-package-writer': ['d4f59afc', key, key, 'Manga and publishing'],
  'pi-roam-message-actions': ['119f4e73', key, key, 'When reverting works', 'Forks share a folder', 'Rewinding for everyone'],
  'pi-roam-thread-sidebar': ['5ddcfdde', tip],
  'pi-roam-usage': ['2edac04a', 'Costs are estimates', 'Models without a price', key, 'Use of your sign-ins', key, key],
  'pi-roam-themes': ['b7f2ad2e', key, tip, tip],
  'pi-roam-scoped-models': ['1d69c35e', tip, key],
  'pi-roam-questionnaire': ['6b45079d', key, 'Messages wait too', 'Questions in shared sessions', tip],
};

export const fingerprint = notes => createHash('sha256').update(notes).digest('hex').slice(0, 8);

// A paragraph or a list item is one note.
export const splitNotes = notes => notes.split(/\n\s*\n|\n(?=• )/).map(note => note.replace(/^• /, '').trim()).filter(Boolean);

export function groupNotes(id, notes, headings = noteHeadings[id]) {
  const items = splitNotes(notes);
  const [reviewed, ...kinds] = headings ?? [];
  // Headings for another text could hide a new risk, and a blank one hides what it covers.
  // Show everything instead.
  const fits = reviewed === fingerprint(notes) && kinds.length === items.length
    && kinds.every(kind => kind === key || kind === tip || kind?.trim());
  const groups = {fits, open: [], folded: [], tips: []};
  items.forEach((text, i) => {
    const kind = fits ? kinds[i] : key;
    if (kind === key) groups.open.push(text);
    else if (kind === tip) groups.tips.push(text);
    else groups.folded.push({heading: kind, text});
  });
  return groups;
}
