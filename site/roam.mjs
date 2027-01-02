import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { plain, summary } from './catalog.mjs';

const read = name => readFileSync(join(import.meta.dirname, '..', name));

// The root README supplies the set, titles and summaries. This list sets the
// card order, and fills in the features and the warning on a plugin's page if its
// README has no "What you can do" or "Before you start". Screenshots are named
// one by one: check each for host names and paths before listing it.
const cards = {
  'pi-roam-cite': {
    icon: 'ask',
    note: 'Don’t send a draft with a citation in it while the plugin is off. The agent would miss the cited text and your comment.',
    features: [
      'Select text in an answer with the mouse, the keyboard or by touch, and cite it in your next message.',
      'Add a comment to a citation, or edit it later in your draft.',
      'Ask about the selected text in a side chat beside the conversation.',
      'Open a citation in a sent message to read the whole text and the comment.',
    ],
    shot: ['toolbar-dark.png', 'Selected text in an answer in Pi Roam, with the actions Cite and Ask in side chat below it'],
  },
  'pi-roam-message-actions': {
    icon: 'git',
    shot: ['buttons-dark.png', 'A chat in Pi Roam with Copy and a pencil under the message, the button Run in terminal on a command and a fork button under the answer'],
  },
  'pi-roam-prompt-rail': {
    icon: 'list',
    shot: ['rail-dark.png', 'A chat in Pi Roam with a column of short lines at its left edge, and a card beside one line with a prompt and the start of its answer'],
  },
  'pi-roam-thread-sidebar': {
    icon: 'list',
    note: 'Replaces the sidebar in Coding. Pi’s own sidebar comes back when you turn the plugin off.',
    features: [
      'See every session as a card with its project, status, title, branch and model provider.',
      'Find running sessions together on the Working shelf.',
      'Snooze a session until a time you choose. It comes back early if it needs an answer from you.',
      'Settle sessions you are done with. A new message brings them back.',
      'Pick up messages you wrote and haven’t sent from their Draft cards.',
    ],
    shot: ['desktop-dark.png', 'Pi Roam with a flat list of threads in the sidebar, showing project, status, title and branch'],
  },
  'pi-roam-overview': {
    icon: 'monitor',
    note: 'Runs Git and other commands on the session’s machine. Usage limits stay off until you allow it to use your Claude Code or Codex sign-in.',
    features: [
      'See the machine, checkout or worktree, branch, pull request and changed lines of a session at a glance.',
      'Switch branches, commit, push, pull or create a pull request from the card.',
      'Run project scripts, and open or stop servers started below the session’s folder.',
      'Check subagents, context use and, if you allow it, what is left of your usage limits.',
      'Show or hide a terminal drawer under the chat and a right panel beside it.',
    ],
    shot: ['desktop-dark.png', 'A chat in Pi Roam with the overview card at its top right, showing checkout, branch, pull request, changes and context'],
  },
  'pi-roam-usage': {
    icon: 'monitor',
    shot: ['cost-dark.png', 'The usage page in Pi Roam with the cost of 30 days per program, a daily chart and totals'],
  },
  'pi-roam-themes': {
    icon: 'palette',
    note: 'Pi Roam has no official way to add themes yet. After an update, some parts can show its own colors until this plugin is updated.',
    shot: ['themes-dark.png', 'The Appearance page in Pi Roam with three color schemes and a grid of theme cards, each with a ball for light mode, dark mode or both'],
  },
  'pi-roam-people-chat': {
    icon: 'ask',
    note: 'Everyone chooses their own password and shares it with nobody. Pi decides who gets the chat’s key, and messages you send to Pi are no longer encrypted.',
    shot: ['window-dark.png', 'A session in Pi Roam with the people chat window at its lower left, above the message box, showing three messages between two people'],
  },
  'pi-roam-questionnaire': {
    icon: 'ask',
    shot: ['single-dark.png', 'A chat in Pi Roam with a question and three options in a panel above the message box, one marked as recommended'],
  },
  'pi-roam-scoped-models': {
    icon: 'list',
    shot: ['favorites-dark.png', 'The model picker above the message box in Pi Roam, with five favorite models, a key for each and the reasoning levels of the chosen one'],
  },
  'pi-roam-session-titles': {
    icon: 'pen',
    note: 'Each new session’s first prompt goes to its model provider for a title. Generate sends text from the whole main conversation to the provider of the model you pick. Both may cost money.',
    shot: ['suggestion-dark.png', 'A panel above the message box in Pi Roam with a suggested session title and the button Apply title'],
  },
  'pi-roam-benchmark-guard': {
    icon: 'shield',
    note: 'A Linux prototype, not a sandbox. It sends each proposed tool call to your reviewer’s model provider. Installing it guards nothing until you add it to a session.',
    features: [
      'Have a separate, tool-free model review each supported tool call before it runs.',
      'Block a call when the reviewer denies it, times out or gives an invalid answer.',
      'Run without approval requests to a person.',
      'Guard only the session you choose and the ones below it.',
    ],
    shot: ['denied-dark.png', 'The steps of a guarded session in Pi Roam: one command ran, the independent reviewer denied a download'],
  },
};

export function roamPlugins() {
  const group = read('README.md').toString().split('### Pi Roam plugins\n')[1]?.split('\n### ')[0] ?? '';
  const rows = [...group.matchAll(/^- \*\*\[([^\]]+)\]\((pi-roam-[a-z0-9-]+)\/README.md\)\*\* — (.+)$/gm)];
  const order = Object.keys(cards);
  if (rows.map(row => row[2]).sort().join() !== [...order].sort().join()) {
    throw Error('Match the Pi Roam plugins in the root README with the cards in site/roam.mjs');
  }
  return rows.map(([, title, id, description]) => {
    const {name, private: internal, keywords, peerDependencies} = JSON.parse(read(id + '/package.json'));
    const plugin = JSON.parse(read(id + '/plugin.json'));
    if (internal || name !== '@firstpick/' + id || !keywords.includes('pi-roam-plugin') || plugin.title !== title) {
      throw Error('Check the Pi Roam package ' + id);
    }
    const host = /^\^(1\.\d+\.\d+)$/.exec(peerDependencies['@earendil-works/pi-roam'])?.[1];
    if (!host) throw Error('Check the Pi Roam version for ' + id);
    const {shot, icon, note, features} = cards[id];
    const readme = read(id + '/README.md').toString();
    const documented = summary(readme);
    const page = {
      features: documented.features.length ? documented.features : features,
      notes: documented.notes || note,
    };
    if (!page.features || !page.notes) throw Error('Add the features and a warning for ' + id);
    const search = [title, description, name, id, 'Pi Roam plugin', page.notes, ...page.features, ...keywords, plain(readme)].join(' ');
    return {id, name, title, description, host, icon, ...page, type: 'Plugin', hosts: ['Pi Roam'], search,
      shot: shot && {bytes: read(`${id}/docs/screenshots/${shot[0]}`), alt: shot[1]}};
  }).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}
