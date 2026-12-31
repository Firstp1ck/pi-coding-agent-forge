import { realpathSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Whether `manifest` is a Pi Roam plugin's `plugin.json`, whose version Pi Roam requires to be `package.json`'s.
 * Told by its schema: other tools keep a `plugin.json` too, with a version of their own.
 */
export function isPiRoamPlugin(manifest) {
  return typeof manifest?.version === 'string' && typeof manifest.$schema === 'string'
    && /\/pi-roam-plugin\.schema\.json$/.test(manifest.$schema);
}

/** The JSON `text` with `version` as its top-level version; every other byte stays, so no formatter objects. */
export function withVersion(text, version) {
  const manifest = JSON.parse(text);
  if (manifest.version === version) return text;
  const expected = JSON.stringify({ ...manifest, version });
  for (const match of text.matchAll(/("version"\s*:\s*)"[^"\\]*"/g)) {
    const next = `${text.slice(0, match.index)}${match[1]}${JSON.stringify(version)}${text.slice(match.index + match[0].length)}`;
    // A nested "version" may come first: only the top-level one gives the manifest meant.
    if (JSON.stringify(JSON.parse(next)) === expected) return next;
  }
  return `${expected}\n`;
}

async function updateVersion(file, version) {
  const text = await readFile(file, 'utf8');
  const next = withVersion(text, version);
  if (next !== text) await writeFile(file, next);
}

/** Gives the plugin in `directory`, if there is one, `version`. */
export async function setPluginVersion(directory, version) {
  const file = path.join(directory, 'plugin.json');
  let manifest;
  try { manifest = JSON.parse(await readFile(file, 'utf8')); }
  catch (error) {
    // A `plugin.json` that isn't JSON is no Pi Roam plugin's, and not this tool's to judge.
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR' || error instanceof SyntaxError) return;
    throw error;
  }
  if (isPiRoamPlugin(manifest)) await updateVersion(file, version);
}

/** Gives the package in `directory`, and the plugin it is, `version`. */
export async function setPackageVersion(directory, version) {
  await updateVersion(path.join(directory, 'package.json'), version);
  await setPluginVersion(directory, version);
}

// For the shell helpers: node manifests.mjs <package directory> <version>. They may run through a linked extension,
// whose path isn't the module's own.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const [directory, version] = process.argv.slice(2);
  if (!directory || !/^\d+\.\d+\.\d+$/.test(version ?? '')) throw new Error('Usage: manifests.mjs <package directory> <version>');
  await setPackageVersion(directory, version);
}
