import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [html, app] = await Promise.all([
  readFile(join(root, "public", "index.html"), "utf8"),
  readFile(join(root, "public", "app.js"), "utf8"),
]);

const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => id);
assert.equal(ids.length, new Set(ids).size, "the static DOM must not duplicate IDs");
assert.match(html, /id="sidePanelLeft"[^>]*aria-label="Left Control Deck"/);
assert.match(html, /id="sidePanel"[^>]*aria-label="Right Control Deck"/);
assert.match(html, /id="sidePanelBodyLeft"[^>]*data-control-deck-body="left"/);
assert.match(html, /id="sidePanelBodyRight"[^>]*data-control-deck-body="right"/);
assert.match(html, /data-control-deck-drop-target="left"/);
assert.match(html, /data-control-deck-drop-target="right"/);
assert.match(html, /id="controlDeckMovementAnnouncer"[^>]*aria-live="polite"/);
assert.match(html, /id="sidePanelResizeHandle"[^>]*role="separator"[^>]*aria-orientation="vertical"[^>]*aria-label="Resize right Control Deck width"[^>]*tabindex="0"/);
assert.match(html, /id="sidePanelLeftResizeHandle"[^>]*role="separator"[^>]*aria-orientation="vertical"[^>]*aria-label="Resize left Control Deck width"[^>]*tabindex="0"/);
assert.match(html, /id="sidePanelEditButton"[^>]*aria-controls="sidePanel"[^>]*aria-pressed="false"/);
assert.match(html, /id="composerActionOrderStatus"[^>]*role="status"[^>]*aria-live="polite"/, "reordering should have a polite live-region announcement");
assert.match(html, /id="fileViewerSearchOverlay"[^>]*aria-hidden="true"[^>]*hidden/, "source search should expose a non-interactive highlight overlay");

for (const [constant, value] of [
  ["UI_LAYOUT_ID_MAX_LENGTH", "256"],
  ["UI_LAYOUT_TITLE_MAX_LENGTH", "160"],
  ["UI_LAYOUT_LIST_MAX_ITEMS", "128"],
  ["UI_LAYOUT_GROUP_MAX_COUNT", "32"],
  ["UI_LAYOUT_GRID_MAX_COLUMNS", "24"],
  ["UI_LAYOUT_GRID_MAX_SLOTS", "4096"],
]) {
  assert.match(app, new RegExp(`const ${constant} = ${value};`), `${constant} should mirror the accepted server-side bound`);
}
assert.doesNotMatch(
  app,
  /UI_LAYOUT_FIELDS = \[[^\]]*(selectedModel|activeTab|queue|attachment|prompt)/i,
  "semantic file, queue, attachment, model, and prompt state must stay out of the durable layout schema",
);

console.log("control-deck-side-panels-static.test.mjs passed");
