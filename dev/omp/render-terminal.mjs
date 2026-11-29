import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [outputDir, xtermDir, playwrightDir, chromiumPath = "/usr/bin/chromium"] = process.argv.slice(2);
if (!outputDir || !xtermDir || !playwrightDir) {
  throw new Error("Usage: render-terminal.mjs OUTPUT_DIR XTERM_PACKAGE_DIR PLAYWRIGHT_PACKAGE_DIR [CHROMIUM]");
}
const out = path.resolve(outputDir);
const manifest = JSON.parse(await fs.readFile(path.join(xtermDir, "package.json"), "utf8"));
if (manifest.name !== "@xterm/xterm" || manifest.version !== "6.0.0") {
  throw new Error("Renderer requires the pinned @xterm/xterm 6.0.0 package");
}
const { chromium } = await import(pathToFileURL(path.resolve(playwrightDir, "index.mjs")).href);
const meta = JSON.parse(await fs.readFile(path.join(out, "provenance.json"), "utf8"));
if (!meta.frames?.length) throw new Error("Capture provenance contains no terminal frames");
const browser = await chromium.launch({ headless: true, executablePath: chromiumPath, args: ["--no-sandbox"] });
try {
  const page = await browser.newPage({ viewport: { width: 1240, height: 1000 }, deviceScaleFactor: 1 });
  const hashes = {};
  for (const frame of meta.frames) {
    const raw = await fs.readFile(path.join(out, frame.raw), "utf8");
    await page.setContent('<!doctype html><meta charset="utf-8"><div id="terminal"></div>');
    await page.addStyleTag({ path: path.join(xtermDir, "css/xterm.css") });
    await page.addStyleTag({ content: "html,body{margin:0;background:#0b0f14}#terminal{padding:16px;width:1200px}.xterm-viewport{overflow-y:hidden!important}" });
    await page.addScriptTag({ path: path.join(xtermDir, "lib/xterm.js") });
    await page.evaluate(async ({ raw, cols, rows }) => {
      window.term = new Terminal({ cols, rows, fontFamily: '"Noto Sans Mono",monospace', fontSize: 14, lineHeight: 1.15,
        scrollback: 20000, theme: { background: "#0b0f14", foreground: "#e6edf3" } });
      term.open(document.querySelector("#terminal"));
      await document.fonts.ready;
      await new Promise((resolve) => term.write(raw, resolve));
      term.scrollToBottom();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, { raw, cols: meta.columns, rows: meta.rows });
    const text = await page.evaluate(() => {
      const buffer = term.buffer.active;
      return Array.from({ length: buffer.length }, (_, i) => buffer.getLine(i)?.translateToString(true) ?? "").join("\n");
    });
    await fs.writeFile(path.join(out, frame.png.replace(/\.png$/, ".txt")), text);
    await page.locator("#terminal").screenshot({ path: path.join(out, frame.png) });
    for (const file of [frame.raw, frame.png]) {
      hashes[file] = createHash("sha256").update(await fs.readFile(path.join(out, file))).digest("hex");
    }
    await page.evaluate(() => term.dispose());
  }
  meta.screenshots = meta.frames.map((frame) => frame.png);
  meta.renderer = { name: manifest.name, version: manifest.version, browser: "headless Chromium", font: "Noto Sans Mono 14px",
    command: process.argv, xtermDir: path.resolve(xtermDir), playwrightDir: path.resolve(playwrightDir) };
  meta.artifactSha256 = hashes;
  await fs.writeFile(path.join(out, "provenance.json"), JSON.stringify(meta, null, 2) + "\n");
  console.log(JSON.stringify({ screenshots: meta.screenshots }));
} finally {
  await browser.close();
}
