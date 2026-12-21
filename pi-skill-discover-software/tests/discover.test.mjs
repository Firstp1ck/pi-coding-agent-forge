import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  EXAMPLE_SPEC,
  checkGallerySpec,
  classifyCodeBlock,
  detectArchitectureHints,
  extractInstallBlocks,
  extractMediaUrls,
  githubHeadingSlug,
  normalizeUrl,
  parseForgeRepo,
  parseHnAlgoliaHits,
  renderGalleryHtml,
  splitSearchTokens,
} from "../skills/discover-software/scripts/discover.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = path.resolve(__dirname, "../skills/discover-software/scripts/discover.mjs");

// 1x1 transparent PNG bytes for local image-embedding tests
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

describe("URL normalization & forge parsing", () => {
  it("normalizes GitHub, Codeberg, GitLab, and SourceHut repos to canonical roots", () => {
    assert.equal(
      parseForgeRepo("https://github.com/dtymoszenko/FlyBudget/blob/main/README.md")?.canonicalUrl,
      "https://github.com/dtymoszenko/FlyBudget",
    );
    assert.equal(
      parseForgeRepo("https://github.com/AcidVegas/Kanopy.git")?.canonicalKey,
      "github.com/acidvegas/kanopy",
    );
    assert.equal(
      parseForgeRepo("https://codeberg.org/alice/MyApp/releases")?.canonicalUrl,
      "https://codeberg.org/alice/MyApp",
    );
    assert.equal(
      parseForgeRepo("https://gitlab.com/group/sub/tool/-/blob/main/README.md")?.canonicalUrl,
      "https://gitlab.com/group/sub/tool",
    );
    assert.equal(
      parseForgeRepo("https://git.sr.ht/~alice/brewlog")?.canonicalUrl,
      "https://git.sr.ht/~alice/brewlog",
    );
  });

  it("ignores reserved GitHub non-repo paths and preserves case-sensitive non-forge paths", () => {
    assert.equal(parseForgeRepo("https://github.com/topics/budgeting"), null);
    const a = normalizeUrl("https://Example.COM/App/Download/");
    const b = normalizeUrl("https://example.com/app/download");
    assert.equal(a.url, "https://example.com/App/Download");
    assert.notEqual(a.key, b.key);
  });
});

describe("GitHub heading anchor slugger", () => {
  it("matches GitHub emoji and punctuation slug rules including duplicates", () => {
    const seen = new Map();
    assert.equal(githubHeadingSlug("🚀 Quick Start", seen), "-quick-start");
    assert.equal(githubHeadingSlug("Installation & Setup", seen), "installation--setup");
    assert.equal(githubHeadingSlug("Install", seen), "install");
    assert.equal(githubHeadingSlug("Install", seen), "install-1");
  });
});

describe("Verbatim fenced install block extraction", () => {
  it("preserves full multi-line Docker commands with loopback binding and security flags verbatim", () => {
    const readme = `# Kanopy

Personal kanban board.

## 🚀 Quick Start

Run locally with Docker:

\`\`\`bash
docker run -d \\
  --name kanopy \\
  --restart unless-stopped \\
  --read-only \\
  --cap-drop=ALL \\
  --security-opt=no-new-privileges:true \\
  --tmpfs /tmp:rw,noexec,nosuid,size=64m \\
  -p 127.0.0.1:8000:8000 \\
  -v kanopy-data:/data \\
  ghcr.io/acidvegas/kanopy:latest
\`\`\`

## Building from Source

\`\`\`bash
git clone https://github.com/acidvegas/kanopy.git
cd kanopy
cargo build --release
\`\`\`
`;

    const { installBlocks } = extractInstallBlocks(readme, "https://github.com/acidvegas/kanopy");
    assert.equal(installBlocks.length, 2);

    const dockerBlock = installBlocks[0];
    assert.equal(dockerBlock.acquisitionType, "CLI install");
    assert.equal(dockerBlock.sectionUrl, "https://github.com/acidvegas/kanopy#-quick-start");
    assert.match(dockerBlock.code, /-p 127\.0\.0\.1:8000:8000 \\/);
    assert.match(dockerBlock.code, /--read-only \\/);
    assert.match(dockerBlock.code, /--cap-drop=ALL \\/);
    assert.match(dockerBlock.code, /--security-opt=no-new-privileges:true \\/);
    assert.match(dockerBlock.code, /--tmpfs \/tmp:rw,noexec,nosuid,size=64m \\/);
    assert.equal(dockerBlock.code.split("\n").length, 10);

    const sourceBlock = installBlocks[1];
    assert.equal(sourceBlock.acquisitionType, "Source build");
    assert.equal(sourceBlock.sectionUrl, "https://github.com/acidvegas/kanopy#building-from-source");
    assert.match(sourceBlock.code, /cargo build --release/);
  });

  it("classifies release binaries, source builds, and piped installers accurately", () => {
    assert.equal(
      classifyCodeBlock("chmod +x MyApp-x86_64.AppImage\n./MyApp-x86_64.AppImage", "bash", "Download").acquisitionType,
      "Release binary/package",
    );
    assert.equal(
      classifyCodeBlock("git clone https://example.com/a.git\ncd a\ncmake -B build && cmake --build build", "sh", "Build").acquisitionType,
      "Source build",
    );
    const piped = classifyCodeBlock("curl -fsSL https://example.com/install.sh | sh", "bash", "Install");
    assert.equal(piped.acquisitionType, "CLI install");
    assert.equal(piped.hasPipedInstaller, true);
  });
});

describe("Media URL extraction and resolution", () => {
  it("resolves relative paths, rewrites GitHub blob URLs, prioritizes GIFs, and filters badges", () => {
    const forge = parseForgeRepo("https://github.com/werb-dev/werb");
    const readme = `# Werb
![CI](https://img.shields.io/github/actions/workflow/status/werb-dev/werb/ci.yml)
[![License](https://badgen.net/badge/license/MIT/blue)](LICENSE)

![Recipe view](docs/screenshots/recipe.png)
![Walkthrough demo](https://github.com/werb-dev/werb/blob/main/docs/demo.gif)
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/screenshots/brew-dark.webp">
  <img src="./docs/screenshots/brew-light.webp" alt="Brew session screen">
</picture>

\`\`\`md
![Ignored inside code fence](docs/fake.png)
\`\`\`
`;

    const { media, filteredMedia } = extractMediaUrls(readme, forge, "main");
    assert.equal(filteredMedia.length, 2);
    assert.equal(media.length, 4);
    assert.equal(media[0].url, "https://raw.githubusercontent.com/werb-dev/werb/main/docs/demo.gif");
    assert.equal(media[0].isAnimated, true);
    assert.ok(media.some((m) => m.url === "https://raw.githubusercontent.com/werb-dev/werb/main/docs/screenshots/recipe.png"));
    assert.ok(media.some((m) => m.url === "https://raw.githubusercontent.com/werb-dev/werb/main/docs/screenshots/brew-dark.webp"));
    assert.ok(!media.some((m) => m.url.includes("fake.png")));
  });
});

describe("HN Algolia Show HN parser", () => {
  it("extracts forge repo URLs from story_text when post URL is a landing page", () => {
    const sample = {
      hits: [
        {
          objectID: "420001",
          title: "Show HN: Pennywise – Local-first TUI budgeting in Rust",
          url: "https://pennywise.example.org",
          story_text: "Source code is here: https://github.com/demo/pennywise.",
          points: 84,
          created_at: "2026-10-12T14:22:00Z",
        },
        {
          objectID: "420002",
          title: "Show HN: BrewNote – Desktop homebrewing app",
          url: "https://codeberg.org/alice/brewnote",
          points: 31,
          created_at: "2026-11-01T09:00:00Z",
        },
      ],
    };
    const leads = parseHnAlgoliaHits(sample, "budgeting");
    assert.equal(leads.length, 2);
    assert.equal(leads[0].url, "https://github.com/demo/pennywise");
    assert.equal(leads[0].hnUrl, "https://news.ycombinator.com/item?id=420001");
    assert.equal(leads[1].url, "https://codeberg.org/alice/brewnote");
  });
});

describe("Search query tokenizer", () => {
  it("splits unquoted words while preserving intentional quoted phrases for gh search repos", () => {
    assert.deepEqual(splitSearchTokens("personal budget tui"), ["personal", "budget", "tui"]);
    assert.deepEqual(splitSearchTokens('"envelope budget" desktop'), ['"envelope budget"', "desktop"]);
  });
});

describe("Architecture hints", () => {
  it("distinguishes Native, TUI, and Local server clues", () => {
    assert.deepEqual(detectArchitectureHints("Built with Rust and Ratatui terminal UI"), ["TUI"]);
    assert.deepEqual(detectArchitectureHints("Cross-platform Tauri desktop app"), ["Native"]);
    assert.deepEqual(detectArchitectureHints("Run with docker compose on localhost:8080"), ["Local server"]);
  });
});

describe("Interactive HTML gallery generator", () => {
  it("renders self-contained HTML with single top disclaimer, verbatim install block, embedded image, XSS escaping, and adjacent footer", () => {
    const tmpBase = process.env.TMPDIR || os.tmpdir();
    const tmpDir = mkdtempSync(path.join(tmpBase, "discover-gallery-test-"));
    try {
      const imgPath = path.join(tmpDir, "screen.png");
      writeFileSync(imgPath, TINY_PNG);

      const verbatimDocker = [
        "docker run -d \\",
        "  --name safe-app \\",
        "  --read-only \\",
        "  -p 127.0.0.1:8080:8080 \\",
        "  ghcr.io/example/safe-app:latest",
      ].join("\n");

      const spec = {
        title: "Personal Budgeting <script>alert(1)</script>",
        categoryType: "broad",
        targetMin: 10,
        generatedAt: "2026-12-05",
        summary: "Test gallery summary.",
        candidates: [
          {
            rank: 1,
            name: "SafeApp",
            url: "https://github.com/example/safe-app",
            purpose: "Envelope budgeting with local SQLite.",
            uiTier: "Standout UI",
            uiCritique: "Clean sidebar hierarchy and crisp progress bars.",
            architecture: "Local server",
            offlineStatus: "Local SQLite, no required cloud services",
            platforms: ["Linux", "macOS"],
            license: "MIT",
            licenseUrl: "https://github.com/example/safe-app/blob/main/LICENSE",
            installType: "CLI install",
            installCommand: verbatimDocker,
            installSourceUrl: "https://github.com/example/safe-app#quick-start",
            installNotes: "Requires Docker.",
            proofOfLife: "Shipped release",
            latestRelease: "v1.4.0",
            activityDate: "2026-11-20",
            discoverySource: "GitHub star band (10..500)",
            media: [
              {
                src: imgPath,
                remoteUrl: "https://raw.githubusercontent.com/example/safe-app/main/screen.png",
                evidenceLabel: "Still screenshot inspected",
                provenance: "Maintainer README screenshot",
                caption: "Monthly budget overview",
              },
            ],
          },
        ],
        adjacent: [
          {
            name: "TrackerOnly",
            url: "javascript:alert(2)",
            architecture: "Local server",
            license: "MIT",
            reason: "Tracks expenses only; no budgeting feature.",
          },
        ],
        exclusions: [
          {
            reason: "Cut (UI)",
            items: [{ name: "OldTable", url: "https://example.org/old", note: "Cluttered unstyled table." }],
          },
        ],
        coverage: {
          stoppingReason: "Test fixture.",
          lanes: [
            { lane: "X / Twitter", status: "Attempted (no useful results)", queries: "site:x.com budgeting", notes: "Expected empty." },
          ],
        },
      };

      const html = renderGalleryHtml(spec, { embedImages: true });

      // Single top-level disclaimer, not repeated per card
      const disclaimerMatches = html.match(/do not prove current runtime behavior/g) || [];
      assert.equal(disclaimerMatches.length, 1);

      // Verbatim multi-line command preserved
      assert.ok(html.includes("--read-only \\"));
      assert.ok(html.includes("-p 127.0.0.1:8080:8080 \\"));
      assert.ok(html.includes("documented, not run"));

      // Local PNG embedded as data URI
      assert.ok(html.includes("data:image/png;base64,iVBORw0KGgo"));

      // XSS escaped & javascript: URL neutralized
      assert.ok(!html.includes("<script>alert(1)</script>"));
      assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
      assert.ok(!html.includes('href="javascript:alert(2)"'));

      // Shortfall banner present (1 < 10) and adjacent section separated
      assert.ok(html.includes("Incomplete result:"));
      assert.ok(html.includes("not counted in qualified total"));

      // Release-package candidate without synthetic installCommand renders download panel
      const relHtml = renderGalleryHtml({
        title: "Release Test",
        categoryType: "niche",
        targetMin: 1,
        candidates: [{
          name: "BinApp",
          url: "https://github.com/example/binapp",
          installType: "Release binary/package",
          installSourceUrl: "https://github.com/example/binapp/releases/tag/v1.0.0",
          installNotes: "Prebuilt AppImage on GitHub Releases.",
        }],
      });
      assert.ok(relHtml.includes("Release / download page"));
      assert.ok(!relHtml.includes("<pre class=\"install-pre\">"));

      // CLI smoke test for `discover.mjs gallery`
      const inJson = path.join(tmpDir, "spec.json");
      const outHtml = path.join(tmpDir, "out.html");
      writeFileSync(inJson, JSON.stringify(spec), "utf8");
      execFileSync("node", [SCRIPT_PATH, "gallery", "--in", inJson, "--out", outHtml], { stdio: "pipe" });
      const written = readFileSync(outHtml, "utf8");
      assert.ok(written.startsWith("<!DOCTYPE html>"));
      assert.ok(written.includes("SafeApp"));
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("gallery input check", () => {
  it("runs through an installed symlink and accepts its own example once an image exists", () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), "discover-check-"));
    try {
      const link = path.join(tmpDir, "discover.mjs");
      symlinkSync(SCRIPT_PATH, link);
      const example = execFileSync("node", [link, "example"], { encoding: "utf8", timeout: 20000 });
      assert.deepEqual(JSON.parse(example), EXAMPLE_SPEC);
      const input = path.join(tmpDir, "verified.json");
      writeFileSync(input, example);
      const good = spawnSync("node", [link, "check", "--in", input], { encoding: "utf8", timeout: 20000 });
      assert.equal(good.status, 0, good.stdout + good.stderr);

      writeFileSync(input, JSON.stringify({ candidates: [{ name: "Thin", url: "https://github.com/a/b" }] }));
      const bad = spawnSync("node", [link, "check", "--in", input], { encoding: "utf8", timeout: 20000 });
      assert.equal(bad.status, 1);
      const fields = JSON.parse(bad.stdout).findings.map((finding) => finding.field);
      for (const field of ["licenseUrl", "uiTier", "proofOfLife", "media", "installCommand"]) assert.ok(fields.includes(field), field);
      assert.equal(spawnSync("node", [link, "check", "--in", path.join(tmpDir, "none.json")], { timeout: 20000 }).status, 2);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("reports the same repository listed twice", () => {
    const second = { ...EXAMPLE_SPEC.candidates[0], name: "Copy", url: "https://github.com/Example/App/" };
    assert.deepEqual(checkGallerySpec({ candidates: [EXAMPLE_SPEC.candidates[0], second] }).map((finding) => finding.field), ["url"]);
  });
});
