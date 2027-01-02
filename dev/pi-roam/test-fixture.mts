import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const copies = new Map<string, string>();

// Chord needs the host SDK outside the plugin it builds. Keep npm ci's SDK
// in the checkout and give disposable test hosts an SDK-free runtime tree: the sources and the packages the plugin
// depends on, as an install of it has them.
export function testPluginFrom(sourceUrl: URL): string {
  const source = fileURLToPath(sourceUrl);
  const existing = copies.get(source);
  if (existing !== undefined) return existing;
  const temp = mkdtempSync(join(tmpdir(), "forge-roam-plugin-"));
  const destination = join(temp, basename(source));
  try {
    cpSync(source, destination, {
      recursive: true,
      filter: (entry) => !["node_modules", "test", "tests", ".git"].includes(relative(source, entry).split(/[\\/]/)[0]),
    });
    // A test's own little plugin may have a plugin.json alone.
    const manifest = join(source, "package.json");
    const { dependencies = {} } = existsSync(manifest) ? JSON.parse(readFileSync(manifest, "utf8")) : {};
    for (const name of Object.keys(dependencies)) {
      const installed = join(source, "node_modules", name);
      if (!existsSync(installed)) throw new Error(`${name} isn't installed in ${source}`);
      // A linked package is copied as what it links to: a test host refuses links out of the plugin.
      cpSync(installed, join(destination, "node_modules", name), {
        recursive: true,
        dereference: true,
        filter: (entry) => relative(installed, entry).split(/[\\/]/)[0] !== "node_modules",
      });
    }
  } catch (error) {
    rmSync(temp, { recursive: true, force: true });
    throw error;
  }
  copies.set(source, destination);
  process.once("exit", () => rmSync(temp, { recursive: true, force: true }));
  return destination;
}
