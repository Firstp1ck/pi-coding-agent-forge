import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { source } from '../agent-skills/catalog.mjs';
import { examples } from './examples.mjs';
import { illustration } from './illustrations.mjs';

// These previews are documented outside the package's pi.image manifest field.
const screenshots = {
  'pi-skill-explainer-video': ['dev/videos/explainer-video-sample/sheet.png', 'Frames from the Stockroom sample video showing a quantity change from 4 to 6'],
  'pi-package-qt-webui': ['pi-package-qt-webui/screenshots/session-settlement.png', 'Qt WebUI with working and settled sessions in the sidebar'],
  'pi-extension-btw': ['pi-package-webui/images/compact/btw.png', 'A side question in Pi Web UI'],
  'pi-extension-git-guided-workflow': ['pi-package-webui/images/compact/guided-git.png', 'Guided Git in Pi Web UI'],
};

function screenshot({id, name, image, imageAlt}) {
  if (screenshots[id]) return screenshots[id];
  const prefix = 'https://unpkg.com/' + name + '/images/';
  if (typeof image !== 'string' || !image.startsWith(prefix)) return;
  const file = image.slice(prefix.length);
  if (/^[\w.-]+\.png$/.test(file)) return [id + '/images/' + file, imageAlt];
}

export function emitArtwork(entries, out, versionedAsset) {
  mkdirSync(join(out, 'images'), {recursive: true});
  const images = new Map();
  for (const entry of entries) {
    const {id} = entry;
    if (id === 'pi-package-webui') continue; // Shares the featured screenshot.
    const shot = screenshot(entry);
    if (shot) {
      const [file, alt] = shot;
      images.set(id, {src: versionedAsset('images/' + id + '.png', source(file)), alt});
    } else if (examples[id]) {
      const key = category(id);
      const {svg, alt} = illustration(entry, examples[id], key, paths[key]);
      images.set(id, {src: versionedAsset('images/' + id + '.svg', svg), alt, illustrated: true});
    }
  }
  return images;
}

const paths = {
  zoom: 'M16 16l5 5M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0M7 10h6m-3-3v6',
  publish: 'M12 16V3m-5 5 5-5 5 5M3 14v5q0 2 2 2h14q2 0 2-2v-5',
  code: 'm7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  git: 'M6 8v8m0 0c0-6 12-1 12-8M3 5a3 3 0 1 0 6 0 3 3 0 1 0-6 0M3 19a3 3 0 1 0 6 0 3 3 0 1 0-6 0M15 5a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  ask: 'M6 18H4q-2 0-2-2V5q0-2 2-2h16q2 0 2 2v11q0 2-2 2h-8l-6 4z M9 8c0-3 6-3 6 0 0 2-3 2-3 4m0 2.6v.1',
  library: 'M3 5v15m4-17v17m4-14v14m4-16 6 15',
  layers: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  search: 'M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0m12 5 6 6',
  monitor: 'M2 4h20v13H2zM8 21h8m-4-4v4M2 8h20',
  palette: 'M12 2a10 10 0 1 0 0 20c3 0 0-5 3-6 3-1 7 2 7-4A10 10 0 0 0 12 2zM6 12v.5m3-5v.5m5-1v.5m3 3v.5',
  memory: 'M8 4h9a3 3 0 0 1 3 3v14H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3h1v12m12 0H7a3 3 0 0 0-3 3M12 8h4',
  list: 'm3 6 2 2 4-5m-6 10 2 2 4-5m-6 9 2 2 4-5M12 6h9m-9 7h9m-9 6h9',
  pen: 'm4 15 12-12q1.5-1.5 3 0l2 2q1.5 1.5 0 3L9 20l-6 1zM14 5l5 5M4 15l5 5',
  flow: 'M3 3h7v6H3zM14 15h7v6h-7zM10 6h5q3 0 3 3v6M6 9v6q0 3 3 3h5',
  chart: 'M4 3v17h17M8 15v-3m5 3V6m5 9V9',
  fast: 'M14 2 4 14h7l-1 8 10-12h-7z',
  film: 'M2 4h20v16H2zm0 4h20M6 4l3 4m3-4 3 4m3-4 3 4m-11 3v6l5-3z',
  shield: 'M12 2 3 6v5q0 7 9 11 9-4 9-11V6zM8 12l3 3 5-6',
  terminal: 'M3 5h18v14H3zM7 9l3 3-3 3m6 0h4',
  back: 'M3 10h11a6 6 0 0 1 0 12h-3M9 4l-6 6 6 6',
  db: 'M3 6a9 3.5 0 1 0 18 0 9 3.5 0 1 0-18 0m0 0v12a9 3.5 0 0 0 18 0V6M3 12a9 3.5 0 0 0 18 0',
  photo: 'M3 3h18v18H3zM3 17l5-5 4 4 4-5 5 5M8 7h1',
  flag: 'M5 21V4c5-4 9 4 15 0v10c-6 4-10-4-15 0',
  npm: 'M2 5h20v12H12v2H8v-2H2zM6 13V9h3v4M12 17V9h3v4m3-4v4',
  repo: 'M5 18V5q0-2 2-2h12v18H7a2.5 2.5 0 1 1 0-5h12M9 7h6',
};

export function glyph(key) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`;
}

const categories = [
  [/release|deploy|upgrade/, 'publish'], [/git-|-pr-/, 'git'], [/workflows|orchestration|architecture|governance|automation|fanout|lifecycle/, 'flow'],
  [/grill|question|conversation|btw/, 'ask'], [/theme|design|presentation/, 'palette'], [/image-generation/, 'photo'],
  [/auth|security|vulnerability|safety|server-audit/, 'shield'], [/research|search|explor|discover|diagnos/, 'search'],
  [/wiki|readme|news|paper/, 'library'], [/memory|learnings|notes/, 'memory'], [/webui|desktop|ui-comparison|tauri|sailfish/, 'monitor'],
  [/quality|review|test|audit|spec-|plan|bug|reliability|requirement|acceptance/, 'list'], [/writing|writer|docx|slop|patch-md/, 'pen'],
  [/chart|report|workbook|analysis|tracker/, 'chart'], [/performance|fast/, 'fast'], [/video/, 'film'], [/reverse/, 'back'],
  [/database|backup/, 'db'], [/bash|-cd$|prompt|environment|composer|mode-toggle/, 'terminal'], [/code|rust/, 'code'],
];

function category(id) {
  return categories.find(([pattern]) => pattern.test(id))?.[1] ?? 'layers';
}

export function packageIcon(id) {
  return glyph(category(id));
}
