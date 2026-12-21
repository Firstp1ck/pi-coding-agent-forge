import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [skill, designTokens, portableTheme, quickshellStyling, routing] = await Promise.all([
  readFile(path.join(root, "skills", "desktop-visual-design", "SKILL.md"), "utf8"),
  readFile(path.join(root, "skills", "desktop-visual-design", "references", "design-tokens.md"), "utf8"),
  readFile(path.join(root, "skills", "desktop-visual-design", "references", "portable-theme-loading.md"), "utf8"),
  readFile(path.join(root, "skills", "desktop-visual-design", "references", "quickshell-plugin-styling.md"), "utf8"),
  readFile(path.join(root, "tests", "routing", "desktop-visual-design.json"), "utf8").then(JSON.parse),
]);

test("standalone apps must follow the live system color scheme", () => {
  assert.match(skill, /Automatic mode must follow the live system preference/);
  assert.match(skill, /UI components own no palette literals/);
  assert.match(portableTheme, /Qt\.styleHints\.colorScheme/);
  assert.match(portableTheme, /Prefer a valid portal result/);
  assert.match(portableTheme, /Test automatic mode without a forced test value/);
  assert.match(portableTheme, /must not contain literal palette colors/);
  assert.match(quickshellStyling, /parent: window\.contentItem/);
  assert.match(quickshellStyling, /surfaceFormat\.opaque: true/);
  assert.match(skill, /visual root belongs to `contentItem`/);
});

test("the fallback comes last and stays restrained", () => {
  assert.match(skill, /only for custom-drawn UI without any of the above/);
  assert.match(designTokens, /Coherent light counterpart/);
  assert.match(designTokens, /Green is reserved for semantic success/);
  assert.match(designTokens, /change contrast or alpha, not width/);
  assert.match(designTokens, /must not force dark mode/);
});

test("both code examples use the state alphas of the token table", () => {
  const row = (name) => designTokens.match(new RegExp(`\\| ${name} \\| ([\\d.]+) \\| ([\\d.]+)`));
  for (const [state, fill, border] of [["normal", "normal", "normal"], ["hover or cursor", "hover", "hover"], ["selected", "selected", null]]) {
    const [, fillAlpha, borderAlpha] = row(state);
    assert(portableTheme.includes(`${fill}Fill: alpha(foreground, ${fillAlpha})`), `${state} fill in QML`);
    if (Number(fillAlpha)) assert(portableTheme.includes(`--fill-${fill}: color-mix(in srgb, var(--foreground) ${Math.round(fillAlpha * 100)}%`), `${state} fill in CSS`);
    if (border) {
      assert(portableTheme.includes(`${border}Border: alpha(foreground, ${borderAlpha})`), `${state} border in QML`);
      assert(portableTheme.includes(`--border-${border}: color-mix(in srgb, var(--foreground) ${Math.round(borderAlpha * 100)}%`), `${state} border in CSS`);
    }
  }
});

test("fallback recipes preserve framed hierarchy and restrained landmarks", () => {
  assert.match(designTokens, /App shells use one thin, square outer frame/);
  assert.match(designTokens, /do not box every row/);
  assert.match(designTokens, /display-scale title or value/);
  assert.match(designTokens, /have an accessible name; do not add an icon dependency/);
  assert.match(designTokens, /Framing should reveal the composition, not create a card grid/);
});

test("routing recognizes forced-light desktop regressions", () => {
  assert(routing.should_trigger.some((prompt) => /forcing light mode.*system dark preference/i.test(prompt)));
});
