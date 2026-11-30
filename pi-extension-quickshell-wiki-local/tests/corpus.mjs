import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

// Synthetic reference passages are authored independently of the retrieval implementation.
export const guides = [
  ["index", "Usage Guide", "[Introduction](@docs/guide/introduction)"],
  ["install-setup", "Installation & Setup", "## Arch\nFixture install command: pacman -S quickshell"],
  ["introduction", "Introduction", "## Creating Windows\nPanelWindow creates the cobalt panel.\n" + "Fixture window context. ".repeat(90) + "\n## Other\nDo not include this sibling in the window extract."],
  ["size-position", "Size and Position", "## Size\nchildrenRect binding loops need attention."],
  ["qml-language", "QML Language", "## Bindings\nReactive bindings update values."],
  ["distribution", "Distribution", "## Sharing\nDistributing configurations requires care."],
];
export const apis = [
  ["Quickshell/PanelWindow", "anchors", "Two opposite anchors determine the panel extent, two opposite anchors are required for this fixture."],
  ["Quickshell.Services.Pipewire/PwNodeAudio", "volume", "Requires PwObjectTracker before reading volume. Fixture passage cobalt-audio-17."],
  ["Quickshell.Services.Pipewire/PwObjectTracker", "objects", "Tracks bound PipeWire objects."],
  ["Quickshell.Services.SystemTray/SystemTrayItem", "display", "Display the menu relative to the parent window."],
  ["Quickshell.Services.SystemTray/SystemTray", "items", "Provides tray items."],
  ["Quickshell.Services.UPower/UPowerDevice", "percentage", "The battery percentage relates to energyCapacity."],
  ["Quickshell.Services.UPower/UPower", "devices", "Provides power devices."],
  ["Quickshell.Io/IpcHandler", "Example", "Call the fixture using qs ipc call."],
  ["Quickshell.Services.Mpris/Mpris", "players", "Provides media players."],
  ["Quickshell.Services.Mpris/MprisPlayer", "canControl", "No details provided"],
];
export const audioPassage = "### volume {#volume}\nRequires PwObjectTracker before reading volume. Fixture passage cobalt-audio-17.";

export async function writeCorpus(base, legacy = false, refreshed = false) {
  if (legacy) {
    await fs.mkdir(base, { recursive: true });
    await fs.writeFile(path.join(base, "versions.json"), JSON.stringify({ default: "v0.3.1", versions: [{ name: "v0.3.1" }] }));
    const dir = path.join(base, "src/guide/v0_3_1");
    await fs.mkdir(dir, { recursive: true });
    for (const [slug, title, body] of guides) await fs.writeFile(path.join(dir, `${slug}.md`), `---\ntitle: ${JSON.stringify(title)}\n---\n${body}\n`);
    return;
  }
  const id = (refreshed ? "b" : "a").repeat(32);
  const root = `${base}.offline`;
  const dir = path.join(root, "snapshots", id);
  await fs.mkdir(dir, { recursive: true });
  const url = (slug) => `https://quickshell.org/docs/v0.3.1/${slug}/`;
  const documents = [
    ...guides.map(([slug, title, text]) => ({ title, text, source: "quickshell-guide", sourceUrl: url(`guide${slug === "index" ? "" : `/${slug}`}`), version: "v0.3.1", links: slug === "index" ? [url("guide/introduction")] : [] })),
    ...apis.map(([slug, heading, passage]) => ({ title: slug.split("/").pop(), text: `### ${heading} {#${heading}}\n${passage}`, source: "quickshell-api", sourceUrl: url(`types/${slug}`), version: "v0.3.1", links: slug.endsWith("PwNodeAudio") ? [url("types/Quickshell.Services.Pipewire/PwObjectTracker")] : [] })),
    { title: "Slider QML Type | Qt 6.11.2", text: "### moved {#moved-signal}\nEmitted when the slider is interactively moved.", source: "qt", sourceUrl: "https://doc.qt.io/qt-6/qml-qtquick-controls-slider.html", version: "6.11.2", links: [] },
  ].map((doc, i) => ({ ...doc, text: refreshed ? doc.text.replace("cobalt-audio-17", "cobalt-refresh-29") : doc.text, file: `${i}`.padStart(4, "0") + ".md" }));
  for (const doc of documents) await fs.writeFile(path.join(dir, doc.file), `# ${doc.title}\n\nSource: ${doc.sourceUrl}\nVersion: ${doc.version}\n\n${doc.text}\n`);
  const raw = JSON.stringify(documents);
  const manifest = { schemaVersion: 1, parserVersion: 1, snapshot: id, quickshellVersion: "v0.3.1", qtVersions: ["6.11.2"], pageCount: documents.length,
    counts: { "quickshell-guide": guides.length, "quickshell-api": apis.length, qt: 1 }, quickshellInventoryCount: guides.length + apis.length,
    sha256: createHash("sha256").update(raw).digest("hex"), coverage: "Synthetic fixture only, not real upstream coverage.", unavailableQtPages: [], selection: "latest", downloadedAt: "2026-11-28T00:00:00Z", receivedBytes: Buffer.byteLength(raw) };
  await fs.writeFile(path.join(dir, "pages.json"), raw);
  await fs.writeFile(path.join(dir, "manifest.json"), JSON.stringify(manifest));
  await fs.writeFile(path.join(root, "current.json"), JSON.stringify({ schemaVersion: 1, snapshot: id, previous: refreshed ? "a".repeat(32) : null }));
}

if (process.argv[1] && await fs.realpath(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await writeCorpus(process.argv[2], process.argv.includes("--legacy"), process.argv.includes("--refresh"));
}
