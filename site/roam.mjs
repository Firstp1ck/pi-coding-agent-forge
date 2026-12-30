import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { plain } from './catalog.mjs';

const read = name => readFileSync(join(import.meta.dirname, '..', name));

// The root README supplies the set, titles and summaries. This list sets the
// card order and adds the one thing to know before installing. Screenshots are
// named one by one: check each for host names and paths before listing it.
const cards = {
  'pi-roam-cite': {
    icon: 'ask',
    note: 'Don’t send a draft with a citation in it while the plugin is off. The agent would miss the cited text and your comment.',
    shot: ['toolbar-dark.png', 'Selected text in an answer in Pi Roam, with the actions Cite and Ask in side chat below it'],
  },
  'pi-roam-message-actions': {
    icon: 'git',
    note: '“Revert files too” also undoes your own edits since that message. It works only in a separate Git worktree and keeps the state before the revert in Git.',
    shot: ['buttons-dark.png', 'A chat in Pi Roam with Copy and a pencil under the message, the button Run in terminal on a command and a fork button under the answer'],
  },
  'pi-roam-thread-sidebar': {
    icon: 'list',
    note: 'Replaces the sidebar in Coding. Pi’s own sidebar comes back when you turn the plugin off.',
    shot: ['desktop-dark.png', 'Pi Roam with a flat list of threads in the sidebar, showing project, status, title and branch'],
  },
  'pi-roam-overview': {
    icon: 'monitor',
    note: 'Runs Git and other commands on the session’s machine. Usage limits stay off until you allow it to use your Claude Code or Codex sign-in.',
    shot: ['desktop-dark.png', 'A chat in Pi Roam with the overview card at its top right, showing checkout, branch, pull request, changes and context'],
  },
  'pi-roam-usage': {
    icon: 'monitor',
    note: 'The cost is an estimate at API prices, not your bill. Limits stay off until you allow it to use your Codex, Claude Code or Antigravity sign-in.',
    shot: ['cost-dark.png', 'The usage page in Pi Roam with the cost of 30 days per program, a daily chart and totals'],
  },
  'pi-roam-people-chat': {
    icon: 'ask',
    note: 'Everyone chooses their own password and shares it with nobody. Pi decides who gets the chat’s key, and messages you send to Pi are no longer encrypted.',
    shot: ['window-dark.png', 'A session in Pi Roam with the people chat window at its lower left, above the message box, showing three messages between two people'],
  },
  'pi-roam-questionnaire': {
    icon: 'ask',
    note: 'Don’t enter passwords or keys. Your answers are stored with the session and go to the agent’s model provider.',
    shot: ['single-dark.png', 'A chat in Pi Roam with a question and three options in a panel above the message box, one marked as recommended'],
  },
  'pi-roam-session-titles': {
    icon: 'pen',
    note: 'Each new session’s first prompt goes to its model provider for a title. Generate sends text from the whole main conversation to the provider of the model you pick. Both may cost money.',
    shot: ['suggestion-dark.png', 'A panel above the message box in Pi Roam with a suggested session title and the button Apply title'],
  },
  'pi-roam-benchmark-guard': {
    icon: 'shield',
    note: 'A Linux prototype, not a sandbox. It sends each proposed tool call to your reviewer’s model provider. Installing it guards nothing until you add it to a session.',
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
    const {shot, ...card} = cards[id];
    const search = [title, description, name, id, 'Pi Roam plugin', card.note, ...keywords, plain(read(id + '/README.md').toString())].join(' ');
    return {id, name, title, description, host, ...card, type: 'Plugin', hosts: ['Pi Roam'], search,
      shot: shot && {bytes: read(`${id}/docs/screenshots/${shot[0]}`), alt: shot[1]}};
  }).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}
