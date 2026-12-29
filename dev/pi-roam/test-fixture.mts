import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const copies = new Map<string, string>();

// Chord needs the host SDK outside the plugin it builds. Keep npm ci's SDK
// in the checkout and give disposable test hosts an SDK-free runtime tree.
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
  } catch (error) {
    rmSync(temp, { recursive: true, force: true });
    throw error;
  }
  copies.set(source, destination);
  process.once("exit", () => rmSync(temp, { recursive: true, force: true }));
  return destination;
}
