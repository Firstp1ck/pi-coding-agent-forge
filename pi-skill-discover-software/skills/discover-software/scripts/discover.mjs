#!/usr/bin/env node
/**
 * Zero-dependency helper CLI for the discover-software Agent Skill.
 *
 * Subcommands:
 *   harvest  --query <q> [--query <q2> ...] [--native-pass] [--web-only] [--limit <n>] [--out <file>]
 *   inspect  [--in <leads.json> | --urls <u1,u2,...>] [--limit <n>] [--concurrency <n>]
 *            [--download-media <dir>] [--out <file>]
 *   example  (prints a sample verified.json)
 *   check    --in <verified.json>
 *   gallery  --in <verified.json> --out <gallery.html> [--no-embed]
 *
 * All retrieved READMEs, metadata, and URLs are treated as untrusted data.
 * Never executes candidate install or build commands.
 */

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const USER_AGENT = "discover-software-skill/0.1 (+https://github.com/Firstp1ck/pi-coding-agent-forge)";
const DEFAULT_TIMEOUT_MS = 15000;
const MAX_MEDIA_BYTES = 12 * 1024 * 1024;
const MAX_EMBED_BYTES = 5 * 1024 * 1024;

// ---------------------------------------------------------------------------
// URL normalization and forge parsing
// ---------------------------------------------------------------------------

export function isSafeHttpUrl(raw) {
  if (typeof raw !== "string") return false;
  try {
    const u = new URL(raw.trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export function parseForgeRepo(rawUrl) {
  if (!isSafeHttpUrl(rawUrl)) return null;
  const u = new URL(rawUrl.trim());
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  const parts = u.pathname.split("/").filter(Boolean);

  if (host === "github.com" && parts.length >= 2) {
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, "");
    const reserved = new Set(["topics", "search", "explore", "marketplace", "sponsors", "orgs", "users", "settings", "notifications", "features", "pricing", "enterprise", "about", "collections", "events", "trending", "login", "join", "new", "pulls", "issues"]);
    if (reserved.has(owner.toLowerCase())) return null;
    return {
      forge: "github",
      host: "github.com",
      owner,
      repo,
      canonicalUrl: `https://github.com/${owner}/${repo}`,
      canonicalKey: `github.com/${owner.toLowerCase()}/${repo.toLowerCase()}`,
    };
  }

  if (host === "codeberg.org" && parts.length >= 2) {
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, "");
    const reserved = new Set(["explore", "user", "org", "assets", "api", "swagger"]);
    if (reserved.has(owner.toLowerCase())) return null;
    return {
      forge: "codeberg",
      host: "codeberg.org",
      owner,
      repo,
      canonicalUrl: `https://codeberg.org/${owner}/${repo}`,
      canonicalKey: `codeberg.org/${owner.toLowerCase()}/${repo.toLowerCase()}`,
    };
  }

  if (host === "gitlab.com" && parts.length >= 2) {
    const reserved = new Set(["explore", "search", "users", "groups", "help", "dashboard", "-", "projects", "snippets", "topics"]);
    if (reserved.has(parts[0].toLowerCase())) return null;
    const dashIdx = parts.indexOf("-");
    const repoParts = dashIdx >= 2 ? parts.slice(0, dashIdx) : parts.slice(0, 2);
    const repoName = repoParts[repoParts.length - 1].replace(/\.git$/i, "");
    repoParts[repoParts.length - 1] = repoName;
    const repoPath = repoParts.join("/");
    return {
      forge: "gitlab",
      host: "gitlab.com",
      owner: repoParts.slice(0, -1).join("/"),
      repo: repoName,
      repoPath,
      canonicalUrl: `https://gitlab.com/${repoPath}`,
      canonicalKey: `gitlab.com/${repoPath.toLowerCase()}`,
    };
  }

  if (host === "git.sr.ht" && parts.length >= 2 && parts[0].startsWith("~")) {
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, "");
    return {
      forge: "sourcehut",
      host: "git.sr.ht",
      owner,
      repo,
      canonicalUrl: `https://git.sr.ht/${owner}/${repo}`,
      canonicalKey: `git.sr.ht/${owner}/${repo}`,
    };
  }

  return null;
}

export function normalizeUrl(rawUrl) {
  if (!isSafeHttpUrl(rawUrl)) return null;
  const forge = parseForgeRepo(rawUrl);
  if (forge) {
    return { url: forge.canonicalUrl, key: forge.canonicalKey, forge };
  }
  const u = new URL(rawUrl.trim());
  const host = u.hostname.toLowerCase();
  const pathname = u.pathname.replace(/\/+$/, "") || "/";
  const cleanUrl = `${u.protocol}//${host}${pathname}${u.search}`;
  // Preserve case-sensitive paths for non-forge hosts
  return { url: cleanUrl, key: `${host}${pathname}`, forge: null };
}

// ---------------------------------------------------------------------------
// Markdown heading anchor slugger (GitHub-compatible)
// ---------------------------------------------------------------------------

export function githubHeadingSlug(rawHeading, seenCounts = new Map()) {
  let text = String(rawHeading || "").trim();
  // Remove markdown links [label](url) -> label
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  // Remove inline HTML tags
  text = text.replace(/<[^>]+>/g, "");
  // Remove markdown emphasis/code punctuation
  text = text.replace(/[`*_~]/g, "");
  text = text.toLowerCase();
  // Keep letters, numbers, spaces, hyphens, underscores (GitHub strips emojis & punctuation
  // and turns each space into a hyphen, preserving leading "-" after an emoji and "--" around "&").
  let slug = text.replace(/[^\p{L}\p{N} _-]/gu, "").replace(/ /g, "-");
  if (!slug || /^-+$/.test(slug)) slug = "section";

  const count = seenCounts.get(slug) || 0;
  seenCounts.set(slug, count + 1);
  return count === 0 ? slug : `${slug}-${count}`;
}

// ---------------------------------------------------------------------------
// Verbatim fenced install/build block extractor
// ---------------------------------------------------------------------------

const INSTALL_HEADING_RE = /\b(install|installation|quick\s*start|getting\s*started|setup|set\s*up|self[- ]?host|docker|compose|deployment|deploy|build|building|compile|from\s*source|running|run\s*locally|download|packages?|usage|cli)\b/i;

const CLI_INSTALL_PATTERNS = [
  /\b(docker|podman)\s+(run|compose|pull)\b/m,
  /\bdocker-compose\s+(up|pull)\b/m,
  /\b(brew|linuxbrew)\s+(install|tap)\b/m,
  /\b(apt|apt-get|dnf|yum|zypper|apk)\s+(install|add)\b/m,
  /\b(pacman|yay|paru)\s+-[A-Za-z]*S/m,
  /\bflatpak\s+install\b/m,
  /\bsnap\s+install\b/m,
  /\bcargo\s+(install|binstall)\b/m,
  /\b(pip|pip3|pipx)\s+install\b/m,
  /\buv\s+(tool\s+install|pip\s+install)\b/m,
  /\b(npm|pnpm|yarn|bun)\s+(install|i|add)\b/m,
  /\bgo\s+install\b/m,
  /\bnix(-env|\s+profile|\s+run|\s+shell)\b/m,
  /\b(winget|scoop|choco)\s+install\b/m,
  /\b(curl|wget)\b[^\n]*\|\s*(ba)?sh\b/m,
  /^\s*services:\s*$/m,
];

const RELEASE_BINARY_PATTERNS = [
  /\b(dpkg\s+-i|rpm\s+-[iU]|chmod\s+\+x\s+[^\n]*\.AppImage)\b/i,
  /\.AppImage\b/i,
  /\/releases\/(latest\/)?download\//i,
  /\b(tar\s+-[A-Za-z]*x|unzip)\b[^\n]*\.(tar\.gz|tgz|tar\.xz|zip)/i,
];

const SOURCE_BUILD_PATTERNS = [
  /\bgit\s+clone\b/m,
  /\bcargo\s+(build|run)\b/m,
  /\b(cmake|meson|ninja|qmake|autoconf|\.\/configure)\b/m,
  /\bmake(\s+install|\s+build|\s+-j)?\b/m,
  /\bgo\s+(build|run)\b/m,
  /\b(npm|pnpm|yarn|bun)\s+run\s+(build|dev|start|tauri)\b/m,
  /\b(dotnet|gradle|\.\/gradlew|mvn)\s+(build|publish|run)\b/m,
  /\bpython3?\s+(-m\s+build|setup\.py)\b/m,
  /\bflutter\s+build\b/m,
];

const PIPED_INSTALLER_RE = /\b(curl|wget)\b[^\n]*\|\s*(sudo\s+)?(env\s+\S+\s+)?(ba|z|da)?sh\b/i;

export function classifyCodeBlock(code, language = "", heading = "") {
  const lang = language.toLowerCase();
  const isComposeYaml = (lang === "yaml" || lang === "yml") && /^\s*services:\s*$/m.test(code);
  const hasPipedInstaller = PIPED_INSTALLER_RE.test(code);

  if (isComposeYaml) {
    return { acquisitionType: "CLI install", hasPipedInstaller: false };
  }
  if (CLI_INSTALL_PATTERNS.some((re) => re.test(code))) {
    // If block has BOTH git clone AND docker compose up, it's a CLI/container install unless it's pure build
    if (/\b(docker|podman)\s+(run|compose)\b|\bdocker-compose\b/m.test(code)) {
      return { acquisitionType: "CLI install", hasPipedInstaller };
    }
    if (/\bgit\s+clone\b/m.test(code) && SOURCE_BUILD_PATTERNS.slice(1).some((re) => re.test(code))) {
      return { acquisitionType: "Source build", hasPipedInstaller };
    }
    return { acquisitionType: "CLI install", hasPipedInstaller };
  }
  if (RELEASE_BINARY_PATTERNS.some((re) => re.test(code))) {
    return { acquisitionType: "Release binary/package", hasPipedInstaller };
  }
  if (SOURCE_BUILD_PATTERNS.some((re) => re.test(code))) {
    return { acquisitionType: "Source build", hasPipedInstaller };
  }
  if (/source|build|compile/i.test(heading) && /^(bash|sh|shell|zsh|console|powershell|pwsh|cmd|)$/.test(lang)) {
    return { acquisitionType: "Source build", hasPipedInstaller };
  }
  return { acquisitionType: "other", hasPipedInstaller };
}

/**
 * Extracts all fenced code blocks verbatim from Markdown with their enclosing
 * heading and exact anchor URL. Never filters or truncates lines inside a fence.
 */
export function extractInstallBlocks(markdown, repoUrl = "") {
  const lines = String(markdown || "").replace(/\r\n/g, "\n").split("\n");
  const seenSlugs = new Map();
  let currentHeading = "";
  let currentAnchor = "";

  const blocks = [];
  let inFence = false;
  let fenceChar = "";
  let fenceLen = 0;
  let fenceLang = "";
  let fenceLines = [];
  let fenceStartLine = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    if (!inFence) {
      const headingMatch = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
      if (headingMatch) {
        currentHeading = headingMatch[2].trim();
        currentAnchor = githubHeadingSlug(currentHeading, seenSlugs);
        continue;
      }

      const openMatch = line.match(/^\s{0,3}(`{3,}|~{3,})([^\n]*)$/);
      if (openMatch) {
        inFence = true;
        fenceChar = openMatch[1][0];
        fenceLen = openMatch[1].length;
        fenceLang = openMatch[2].trim().split(/\s+/)[0] || "";
        fenceLines = [];
        fenceStartLine = i + 1;
        continue;
      }
    } else {
      const closeRe = new RegExp(`^\\s{0,3}${fenceChar}{${fenceLen},}\\s*$`);
      if (closeRe.test(line)) {
        const code = fenceLines.join("\n").replace(/\n+$/, "");
        if (code.trim().length > 0) {
          const isInstallSection = INSTALL_HEADING_RE.test(currentHeading);
          const { acquisitionType, hasPipedInstaller } = classifyCodeBlock(code, fenceLang, currentHeading);
          const sectionUrl = repoUrl
            ? (currentAnchor ? `${repoUrl}#${currentAnchor}` : repoUrl)
            : (currentAnchor ? `#${currentAnchor}` : "");
          blocks.push({
            heading: currentHeading || "(top)",
            anchor: currentAnchor,
            sectionUrl,
            language: fenceLang.toLowerCase(),
            lineStart: fenceStartLine,
            acquisitionType,
            isInstallSection,
            hasPipedInstaller,
            code,
          });
        }
        inFence = false;
        fenceLines = [];
      } else {
        fenceLines.push(line);
      }
    }
  }

  const rankOrder = { "CLI install": 1, "Release binary/package": 2, "Source build": 3, other: 4 };
  const installBlocks = blocks
    .filter((b) => b.acquisitionType !== "other")
    .sort((a, b) => {
      if (a.isInstallSection !== b.isInstallSection) return a.isInstallSection ? -1 : 1;
      return (rankOrder[a.acquisitionType] || 9) - (rankOrder[b.acquisitionType] || 9);
    });

  return { installBlocks, allBlocksCount: blocks.length };
}

// ---------------------------------------------------------------------------
// Media / screenshot URL extraction and resolution
// ---------------------------------------------------------------------------

const BADGE_OR_DECOR_URL_RE = /(shields\.io|badgen\.net|badge\.fury\.io|codecov\.io|coveralls\.io|travis-ci\.(org|com)|circleci\.com|img\.shields|github\.com\/[^/]+\/[^/]+\/actions\/workflows\/.*badge|github\.com\/[^/]+\/[^/]+\/workflows\/.*badge|api\.star-history\.com|star-history\.com|buymeacoffee\.com|ko-fi\.com|patreon\.com|opencollective\.com|liberapay\.com|contrib\.rocks|repobeats\.axiom\.co|komarev\.com|visitor-badge|vercel\.com\/button|deploy\.heroku|f-droid\.org\/badge|play\.google\.com\/intl|developer\.apple\.com\/.*badge|flathub\.org\/api\/badge|flathub\.org\/assets\/badges|static\.pepy\.tech|snyk\.io\/test|sonarcloud\.io|codacy\.com|deepsource\.io|app\.fossa\.com|goreportcard\.com|deps\.rs|crates\.io\/.*badge|badge\.svg|\/badges?\/)/i;

const BADGE_ALT_RE = /^(build|ci|tests?|coverage|license|version|release|downloads?|stars?|forks?|issues?|prs?|contributors?|sponsor|donate|discord|matrix|chat|twitter|follow|npm|pypi|crates|docker\s*pulls?|workflow|status|logo|icon|banner|get\s+it\s+on|download\s+on)$/i;

const UI_MEDIA_BOOST_RE = /(screenshot|screen|demo|preview|ui|gui|tui|dashboard|window|main|app|budget|recipe|brew|board|calendar|editor|overview|dark|light|desktop|interface|walkthrough|capture|\.gif$|\.webp$|\.mp4$|\.webm$)/i;

export function resolveMediaUrl(rawSrc, forgeInfo, defaultBranch = "main") {
  if (!rawSrc || typeof rawSrc !== "string") return null;
  let src = rawSrc.trim().replace(/^<|>$/g, "");
  if (!src || src.startsWith("data:") || src.startsWith("#")) return null;

  // Rewrite GitHub blob URLs to raw.githubusercontent.com
  const ghBlob = src.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^?#]+)(?:\?.*)?$/i);
  if (ghBlob) {
    return `https://raw.githubusercontent.com/${ghBlob[1]}/${ghBlob[2]}/${ghBlob[3]}`;
  }
  const ghRaw = src.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/raw\/([^?#]+)(?:\?.*)?$/i);
  if (ghRaw) {
    return `https://raw.githubusercontent.com/${ghRaw[1]}/${ghRaw[2]}/${ghRaw[3]}`;
  }

  if (/^https?:\/\//i.test(src)) {
    return src;
  }

  // Relative path resolution against forge repo
  if (!forgeInfo) return null;
  const cleanPath = src.replace(/^\.\//, "").replace(/^\/+/, "");
  if (forgeInfo.forge === "github") {
    return `https://raw.githubusercontent.com/${forgeInfo.owner}/${forgeInfo.repo}/${defaultBranch}/${cleanPath}`;
  }
  if (forgeInfo.forge === "codeberg") {
    return `https://codeberg.org/${forgeInfo.owner}/${forgeInfo.repo}/raw/branch/${defaultBranch}/${cleanPath}`;
  }
  if (forgeInfo.forge === "gitlab") {
    return `https://gitlab.com/${forgeInfo.repoPath}/-/raw/${defaultBranch}/${cleanPath}`;
  }
  if (forgeInfo.forge === "sourcehut") {
    return `https://git.sr.ht/${forgeInfo.owner}/${forgeInfo.repo}/blob/${defaultBranch}/${cleanPath}`;
  }
  return null;
}

export function extractMediaUrls(markdown, forgeInfo = null, defaultBranch = "main") {
  const text = String(markdown || "");
  // Strip fenced code blocks so example markdown inside code fences is ignored
  const withoutFences = text.replace(/^\s{0,3}(`{3,}|~{3,})[\s\S]*?^\s{0,3}\1\s*$/gm, "");

  const found = [];
  const seen = new Set();

  function addMedia(rawSrc, alt = "", tag = "img") {
    const resolved = resolveMediaUrl(rawSrc, forgeInfo, defaultBranch);
    if (!resolved || !isSafeHttpUrl(resolved)) return;
    if (seen.has(resolved)) return;
    seen.add(resolved);

    const lowerUrl = resolved.toLowerCase();
    const isAnimated = /\.(gif|mp4|webm|mov)(\?|$)/i.test(lowerUrl) || tag === "video";
    const isSvg = /\.svg(\?|$)/i.test(lowerUrl);
    const trimmedAlt = (alt || "").trim();
    const isLikelyBadge =
      BADGE_OR_DECOR_URL_RE.test(resolved) ||
      BADGE_ALT_RE.test(trimmedAlt) ||
      (/(^|\/)(logo|icon|favicon|avatar|wordmark)[-_.]?\w*\.(png|svg|jpg|webp)$/i.test(lowerUrl) && !/screenshot|screen|demo|ui|app/i.test(trimmedAlt));

    found.push({
      url: resolved,
      rawSrc,
      alt: trimmedAlt,
      tag,
      isAnimated,
      isSvg,
      isLikelyBadge,
    });
  }

  // Markdown images: ![alt](url "optional title")
  const mdImgRe = /!\[([^\]]*)\]\(\s*(<[^>]+>|[^\s)]+)(?:\s+["'][^"']*["'])?\s*\)/g;
  let m;
  while ((m = mdImgRe.exec(withoutFences)) !== null) {
    addMedia(m[2], m[1], "md");
  }

  // HTML <img>, <video>, <source> (supports both src and <picture> srcset)
  const htmlTagRe = /<(img|video|source)\b([^>]*?)>/gi;
  while ((m = htmlTagRe.exec(withoutFences)) !== null) {
    const tag = m[1].toLowerCase();
    const attrs = m[2];
    const srcMatch = attrs.match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    const srcsetMatch = !srcMatch ? attrs.match(/\bsrcset\s*=\s*(?:"([^"]+)"|'([^']+)')/i) : null;
    if (!srcMatch && !srcsetMatch) continue;
    const altMatch = attrs.match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const widthMatch = attrs.match(/\bwidth\s*=\s*(?:"(\d+)"|'(\d+)'|(\d+))/i);
    const width = widthMatch ? Number(widthMatch[1] || widthMatch[2] || widthMatch[3]) : null;
    let src = srcMatch ? (srcMatch[1] || srcMatch[2] || srcMatch[3]) : (srcsetMatch[1] || srcsetMatch[2] || "");
    if (!srcMatch && src) {
      src = src.split(",")[0].trim().split(/\s+/)[0];
    }
    const alt = altMatch ? (altMatch[1] ?? altMatch[2] ?? "") : "";
    if (width !== null && width > 0 && width <= 64) {
      // Tiny inline icon
      const resolved = resolveMediaUrl(src, forgeInfo, defaultBranch);
      if (resolved && !seen.has(resolved)) {
        seen.add(resolved);
        found.push({ url: resolved, rawSrc: src, alt, tag, isAnimated: false, isSvg: /\.svg/i.test(resolved), isLikelyBadge: true });
      }
      continue;
    }
    addMedia(src, alt, tag);
  }

  // GitHub bare user-attachments asset URLs on their own line (GitHub renders uploaded videos/images inline)
  const bareAssetRe = /^(https:\/\/github\.com\/user-attachments\/assets\/[a-f0-9-]+)\s*$/gim;
  while ((m = bareAssetRe.exec(withoutFences)) !== null) {
    addMedia(m[1], "GitHub attachment", "attachment");
  }

  const candidates = found
    .filter((item) => !item.isLikelyBadge)
    .sort((a, b) => {
      // Prioritize animated demos, then raster images with UI keywords, then other raster, then SVGs
      const score = (x) =>
        (x.isAnimated ? 4 : 0) +
        (UI_MEDIA_BOOST_RE.test(`${x.url} ${x.alt}`) ? 2 : 0) +
        (x.isSvg ? -3 : 1);
      return score(b) - score(a);
    });

  const filtered = found.filter((item) => item.isLikelyBadge);
  return { media: candidates, filteredMedia: filtered };
}

// ---------------------------------------------------------------------------
// Architecture & License heuristics (advisory hints for agent verification)
// ---------------------------------------------------------------------------

const OSI_SPDX_IDS = new Set([
  "MIT", "Apache-2.0", "GPL-2.0", "GPL-2.0-only", "GPL-2.0-or-later",
  "GPL-3.0", "GPL-3.0-only", "GPL-3.0-or-later",
  "AGPL-3.0", "AGPL-3.0-only", "AGPL-3.0-or-later",
  "LGPL-2.1", "LGPL-2.1-only", "LGPL-2.1-or-later",
  "LGPL-3.0", "LGPL-3.0-only", "LGPL-3.0-or-later",
  "BSD-2-Clause", "BSD-3-Clause", "BSD-3-Clause-Clear",
  "MPL-2.0", "ISC", "Unlicense", "CC0-1.0", "0BSD", "Zlib",
  "EUPL-1.2", "Artistic-2.0", "BSL-1.0", "EPL-2.0", "CDDL-1.0",
]);

export function detectArchitectureHints(readme, topics = [], topLevelFiles = []) {
  const haystack = `${readme || ""}\n${topics.join(" ")}\n${topLevelFiles.join(" ")}`;
  const hints = new Set();

  if (/\b(tui|terminal\s+ui|ratatui|bubbletea|bubble\s*tea|textual|ncurses|curses|crossterm|blessed|ink)\b/i.test(haystack)) {
    hints.add("TUI");
  }
  if (/\b(tauri|electron|qt[56]?|pyqt|pyside|gtk[34]?|libadwaita|wxwidgets|fltk|iced|slint|egui|imgui|swiftui|avalonia|wails|flutter|desktop\s+app|appimage|flatpak|\.dmg)\b/i.test(haystack)) {
    hints.add("Native");
  }
  if (/\b(docker|docker-compose|compose\.ya?ml|self[- ]?host(ed|ing)?|localhost:\d+|127\.0\.0\.1:\d+|web\s*ui|web\s*app|fastapi|django|flask|rails|laravel)\b/i.test(haystack)) {
    hints.add("Local server");
  }
  return [...hints];
}

export function detectReleasePackageTypes(assets = []) {
  const types = new Set();
  for (const asset of assets) {
    const name = (asset.name || "").toLowerCase();
    if (name.endsWith(".appimage")) types.add("AppImage");
    else if (name.endsWith(".deb")) types.add("deb");
    else if (name.endsWith(".rpm")) types.add("rpm");
    else if (name.endsWith(".flatpak")) types.add("Flatpak");
    else if (name.endsWith(".dmg") || name.endsWith(".pkg")) types.add("macOS dmg/pkg");
    else if (name.endsWith(".msi") || name.endsWith(".exe")) types.add("Windows installer/exe");
    else if (name.endsWith(".tar.gz") || name.endsWith(".tgz") || name.endsWith(".tar.xz") || name.endsWith(".zip")) types.add("Archive");
  }
  return [...types];
}

// ---------------------------------------------------------------------------
// HTTP & GitHub CLI transport helpers
// ---------------------------------------------------------------------------

let ghAuthCache = null;

async function hasGhAuth() {
  if (ghAuthCache !== null) return ghAuthCache;
  try {
    await execFileAsync("gh", ["auth", "status"], { timeout: 6000 });
    ghAuthCache = true;
  } catch {
    ghAuthCache = false;
  }
  return ghAuthCache;
}

async function fetchJson(url, timeoutMs = DEFAULT_TIMEOUT_MS, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": USER_AGENT, Accept: "application/json", ...headers },
      redirect: "follow",
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // non-JSON
    }
    return { ok: res.ok, status: res.status, headers: res.headers, json, text };
  } catch (err) {
    return { ok: false, status: 0, error: err?.message || String(err), headers: new Headers(), json: null, text: "" };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchText(url, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": USER_AGENT },
      redirect: "follow",
    });
    if (!res.ok) return { ok: false, status: res.status, text: "", url: res.url };
    const text = await res.text();
    return { ok: true, status: res.status, text, url: res.url };
  } catch (err) {
    return { ok: false, status: 0, error: err?.message || String(err), text: "", url };
  } finally {
    clearTimeout(timer);
  }
}

async function ghApi(endpoint, { includeHeaders = false } = {}) {
  const args = ["api", endpoint];
  if (includeHeaders) args.push("-i");
  const { stdout } = await execFileAsync("gh", args, {
    timeout: DEFAULT_TIMEOUT_MS,
    maxBuffer: 8 * 1024 * 1024,
  });
  if (!includeHeaders) {
    return { body: JSON.parse(stdout), headers: {} };
  }
  const splitIdx = stdout.indexOf("\r\n\r\n");
  const sep = splitIdx >= 0 ? "\r\n\r\n" : "\n\n";
  const idx = stdout.indexOf(sep);
  const rawHeaders = idx >= 0 ? stdout.slice(0, idx) : "";
  const rawBody = idx >= 0 ? stdout.slice(idx + sep.length) : stdout;
  const headers = {};
  for (const line of rawHeaders.split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon > 0) {
      headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
    }
  }
  return { body: JSON.parse(rawBody), headers };
}

// ---------------------------------------------------------------------------
// Phase 1: Harvest (GitHub star bands + native/TUI pass + HN Algolia Show HN)
// ---------------------------------------------------------------------------

export function parseHnAlgoliaHits(json, queryLabel = "Show HN") {
  const leads = [];
  const hits = Array.isArray(json?.hits) ? json.hits : [];
  const urlRe = /https?:\/\/[^\s<>"')]+/g;

  for (const hit of hits) {
    const hnUrl = hit.objectID ? `https://news.ycombinator.com/item?id=${hit.objectID}` : null;
    const candidateUrls = [];
    if (hit.url && isSafeHttpUrl(hit.url)) candidateUrls.push(hit.url);
    if (typeof hit.story_text === "string") {
      const matches = hit.story_text.match(urlRe) || [];
      for (const m of matches) {
        const cleaned = m.replace(/[.,;:!?]+$/, "");
        if (isSafeHttpUrl(cleaned)) candidateUrls.push(cleaned);
      }
    }
    // Prefer a code forge URL if multiple URLs are present in the Show HN post
    const forgeUrl = candidateUrls.find((u) => parseForgeRepo(u) !== null);
    const chosen = forgeUrl || candidateUrls[0];
    if (!chosen) continue;

    const norm = normalizeUrl(chosen);
    if (!norm) continue;
    leads.push({
      url: norm.url,
      canonicalKey: norm.key,
      name: (hit.title || "").replace(/^Show HN:\s*/i, "").trim(),
      description: (hit.title || "").trim(),
      stars: null,
      pushedAt: hit.created_at ? hit.created_at.slice(0, 10) : null,
      sources: [`Show HN (${queryLabel})`],
      hnUrl,
      hnPoints: hit.points ?? null,
    });
  }
  return leads;
}

export function splitSearchTokens(query) {
  const tokens = [];
  const re = /"([^"]+)"|(\S+)/g;
  let m;
  while ((m = re.exec(String(query || ""))) !== null) {
    tokens.push(m[1] !== undefined ? `"${m[1]}"` : m[2]);
  }
  return tokens;
}

async function runGhRepoSearch(query, { stars, pushed, limit = 15 } = {}) {
  const tokens = splitSearchTokens(query);
  const args = [
    "search", "repos", ...tokens,
    "--archived=false",
    "--limit", String(limit),
    "--json", "fullName,name,description,url,stargazersCount,updatedAt,language,license",
  ];
  if (stars) args.push("--stars", stars);
  if (pushed) args.push("--updated", pushed);

  const { stdout } = await execFileAsync("gh", args, {
    timeout: DEFAULT_TIMEOUT_MS,
    maxBuffer: 4 * 1024 * 1024,
  });
  const items = JSON.parse(stdout || "[]");
  return items.map((r) => {
    const norm = normalizeUrl(r.url);
    return {
      url: norm ? norm.url : r.url,
      canonicalKey: norm ? norm.key : r.url,
      name: r.name || r.fullName,
      description: r.description || "",
      stars: r.stargazersCount ?? null,
      pushedAt: r.updatedAt ? String(r.updatedAt).slice(0, 10) : null,
      language: r.language || null,
      licenseHint: r.license?.key || null,
    };
  });
}

async function runGitHubRestSearch(query, { stars, pushed, limit = 15 } = {}) {
  let q = `${query} archived:false`;
  if (stars) q += ` stars:${stars}`;
  if (pushed) q += ` pushed:${pushed}`;
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&per_page=${Math.min(limit, 30)}`;
  const res = await fetchJson(url);
  if (!res.ok || !Array.isArray(res.json?.items)) {
    throw new Error(`GitHub REST search failed (${res.status}): ${res.error || res.json?.message || "unknown"}`);
  }
  return res.json.items.map((r) => {
    const norm = normalizeUrl(r.html_url);
    return {
      url: norm ? norm.url : r.html_url,
      canonicalKey: norm ? norm.key : r.html_url,
      name: r.name || r.full_name,
      description: r.description || "",
      stars: r.stargazers_count ?? null,
      pushedAt: r.pushed_at ? String(r.pushed_at).slice(0, 10) : null,
      language: r.language || null,
      licenseHint: r.license?.spdx_id || null,
    };
  });
}

export async function harvestLeads({ queries = [], nativePass = true, limitPerQuery = 15 } = {}) {
  const ghReady = await hasGhAuth();
  const deduped = new Map();
  const ledger = [];

  function mergeLead(lead, sourceLabel) {
    if (!lead?.canonicalKey) return;
    const existing = deduped.get(lead.canonicalKey);
    if (existing) {
      if (!existing.sources.includes(sourceLabel)) existing.sources.push(sourceLabel);
      if (existing.stars == null && lead.stars != null) existing.stars = lead.stars;
      if (!existing.description && lead.description) existing.description = lead.description;
      if (!existing.hnUrl && lead.hnUrl) existing.hnUrl = lead.hnUrl;
      return;
    }
    deduped.set(lead.canonicalKey, {
      ...lead,
      sources: Array.isArray(lead.sources) ? [...new Set([...lead.sources, sourceLabel])] : [sourceLabel],
    });
  }

  const recentDate = new Date(Date.now() - 270 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const ghSearchFn = ghReady ? runGhRepoSearch : runGitHubRestSearch;
  const ghTransport = ghReady ? "gh search repos (authenticated)" : "GitHub REST search (unauthenticated fallback)";
  let ghRateLimited = false;

  for (let qi = 0; qi < queries.length; qi += 1) {
    const q = queries[qi].trim();
    if (!q) continue;

    // Star bands + emerging recent pass (budgeted to stay well within GitHub's 30 req/min search limit)
    const bands = [
      { label: `GitHub stars:10..500 (${q})`, stars: "10..500", pushed: null, query: q },
      { label: `GitHub stars:500..3000 (${q})`, stars: "500..3000", pushed: null, query: q },
      { label: `GitHub recent emerging (${q})`, stars: "0..100", pushed: `>=${recentDate}`, query: q },
    ];
    if (nativePass && qi === 0) {
      bands.push(
        { label: `GitHub desktop pass (${q})`, stars: "5..3000", pushed: null, query: `${q} desktop` },
        { label: `GitHub TUI pass (${q})`, stars: "5..3000", pushed: null, query: `${q} tui` },
      );
    }

    for (const band of bands) {
      if (ghRateLimited) {
        ledger.push({ lane: ghTransport, query: band.label, status: "skipped-rate-limit", count: 0 });
        continue;
      }
      try {
        const items = await ghSearchFn(band.query, { stars: band.stars, pushed: band.pushed, limit: limitPerQuery });
        for (const item of items) mergeLead(item, band.label);
        ledger.push({ lane: ghTransport, query: `${band.query} [stars:${band.stars}${band.pushed ? ` pushed:${band.pushed}` : ""}]`, status: "ok", count: items.length });
      } catch (err) {
        const msg = err?.message || String(err);
        if (/rate limit|403/i.test(msg)) ghRateLimited = true;
        ledger.push({ lane: ghTransport, query: band.label, status: "error", error: msg, count: 0 });
      }
    }

    // Hacker News Algolia Show HN API (free, unauthenticated JSON)
    const hnUrl = `https://hn.algolia.com/api/v1/search?tags=show_hn&query=${encodeURIComponent(q)}&hitsPerPage=${Math.min(limitPerQuery * 2, 30)}`;
    const hnRes = await fetchJson(hnUrl);
    if (hnRes.ok && hnRes.json) {
      const hnLeads = parseHnAlgoliaHits(hnRes.json, q);
      for (const item of hnLeads) mergeLead(item, `Show HN (${q})`);
      ledger.push({ lane: "HN Algolia (show_hn)", query: q, status: "ok", count: hnLeads.length });
    } else {
      ledger.push({ lane: "HN Algolia (show_hn)", query: q, status: "error", error: hnRes.error || `HTTP ${hnRes.status}`, count: 0 });
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    ghAuthenticated: ghReady,
    totalUniqueLeads: deduped.size,
    ledger,
    leads: [...deduped.values()],
  };
}

// ---------------------------------------------------------------------------
// Phase 2: Bulk repository inspection
// ---------------------------------------------------------------------------

function parseLastPageFromLink(linkHeader) {
  if (!linkHeader) return null;
  const match = linkHeader.match(/[?&]page=(\d+)>;\s*rel="last"/i);
  return match ? Number(match[1]) : null;
}

async function downloadMediaFiles(mediaList, targetDir, slugPrefix, maxFiles = 3) {
  mkdirSync(targetDir, { recursive: true });
  const downloaded = [];

  for (const item of mediaList.slice(0, maxFiles)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
    try {
      const res = await fetch(item.url, {
        signal: controller.signal,
        headers: { "User-Agent": USER_AGENT },
        redirect: "follow",
      });
      if (!res.ok) {
        downloaded.push({ ...item, localPath: null, downloadError: `HTTP ${res.status}` });
        continue;
      }
      const contentType = (res.headers.get("content-type") || "").toLowerCase();
      if (!contentType.startsWith("image/") && !contentType.startsWith("video/") && !contentType.includes("octet-stream")) {
        downloaded.push({ ...item, localPath: null, downloadError: `non-media content-type: ${contentType}` });
        continue;
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length === 0 || buf.length > MAX_MEDIA_BYTES) {
        downloaded.push({ ...item, localPath: null, downloadError: `size out of bounds (${buf.length} bytes)` });
        continue;
      }
      const extFromType = contentType.includes("png") ? ".png"
        : contentType.includes("jpeg") || contentType.includes("jpg") ? ".jpg"
          : contentType.includes("webp") ? ".webp"
            : contentType.includes("gif") ? ".gif"
              : contentType.includes("svg") ? ".svg"
                : contentType.includes("mp4") ? ".mp4"
                  : contentType.includes("webm") ? ".webm"
                    : path.extname(new URL(item.url).pathname).slice(0, 6) || ".bin";
      const hash = createHash("sha256").update(item.url).digest("hex").slice(0, 8);
      const fileName = `${slugPrefix.replace(/[^a-z0-9_-]/gi, "_")}_${hash}${extFromType}`;
      const localPath = path.join(targetDir, fileName);
      writeFileSync(localPath, buf);
      downloaded.push({ ...item, localPath, contentType, bytes: buf.length });
    } catch (err) {
      downloaded.push({ ...item, localPath: null, downloadError: err?.message || String(err) });
    } finally {
      clearTimeout(timer);
    }
  }
  return downloaded;
}

async function inspectGitHubRepo(forge, { downloadMediaDir = null } = {}) {
  const ghReady = await hasGhAuth();
  const baseEndpoint = `repos/${forge.owner}/${forge.repo}`;
  const result = {
    url: forge.canonicalUrl,
    canonicalKey: forge.canonicalKey,
    forge: "github",
    name: forge.repo,
    owner: forge.owner,
    status: "ok",
    errors: [],
  };

  let repoMeta = null;
  if (ghReady) {
    try {
      ({ body: repoMeta } = await ghApi(baseEndpoint));
    } catch (err) {
      result.errors.push(`gh api repo failed: ${err?.message || err}`);
    }
  }
  if (!repoMeta) {
    const res = await fetchJson(`https://api.github.com/${baseEndpoint}`);
    if (res.ok && res.json) repoMeta = res.json;
    else result.errors.push(`REST repo failed (${res.status})`);
  }

  const defaultBranch = repoMeta?.default_branch || "main";
  result.defaultBranch = defaultBranch;
  result.description = repoMeta?.description || "";
  result.homepage = repoMeta?.homepage || "";
  result.stars = repoMeta?.stargazers_count ?? null;
  result.language = repoMeta?.language || null;
  result.topics = Array.isArray(repoMeta?.topics) ? repoMeta.topics : [];
  result.archived = Boolean(repoMeta?.archived);
  result.createdAt = repoMeta?.created_at ? repoMeta.created_at.slice(0, 10) : null;
  result.pushedAt = repoMeta?.pushed_at ? repoMeta.pushed_at.slice(0, 10) : null;

  // License check (API + raw file verification)
  let licenseSpdx = repoMeta?.license?.spdx_id || null;
  if (licenseSpdx === "NOASSERTION") licenseSpdx = null;
  let licenseUrl = null;
  let licenseSnippet = null;
  if (ghReady) {
    try {
      const { body: lic } = await ghApi(`${baseEndpoint}/license`);
      licenseSpdx = lic?.license?.spdx_id && lic.license.spdx_id !== "NOASSERTION" ? lic.license.spdx_id : licenseSpdx;
      licenseUrl = lic?.download_url || lic?.html_url || null;
      if (lic?.content) {
        licenseSnippet = Buffer.from(lic.content, "base64").toString("utf8").split(/\r?\n/).slice(0, 8).join("\n").trim();
      }
    } catch {
      // fall through to raw probe
    }
  }
  if (!licenseUrl) {
    for (const candidate of ["LICENSE", "LICENSE.md", "LICENSE.txt", "COPYING", "LICENSE-MIT", "LICENSE-APACHE"]) {
      const rawUrl = `https://raw.githubusercontent.com/${forge.owner}/${forge.repo}/${defaultBranch}/${candidate}`;
      const probe = await fetchText(rawUrl, 8000);
      if (probe.ok && probe.text.trim().length > 20) {
        licenseUrl = rawUrl;
        licenseSnippet = probe.text.split(/\r?\n/).slice(0, 8).join("\n").trim();
        break;
      }
    }
  }
  result.license = {
    spdxId: licenseSpdx,
    url: licenseUrl,
    isOsiLikely: Boolean(licenseSpdx && OSI_SPDX_IDS.has(licenseSpdx)),
    snippet: licenseSnippet,
  };

  // Proof-of-life: commit count, top-level files, latest release
  let commitCount = null;
  let topLevelFiles = [];
  let latestRelease = null;

  if (ghReady) {
    const [commitsRes, contentsRes, releaseRes] = await Promise.allSettled([
      ghApi(`${baseEndpoint}/commits?per_page=1`, { includeHeaders: true }),
      ghApi(`${baseEndpoint}/contents`),
      ghApi(`${baseEndpoint}/releases?per_page=5`),
    ]);

    if (commitsRes.status === "fulfilled") {
      commitCount = parseLastPageFromLink(commitsRes.value.headers.link) ?? (Array.isArray(commitsRes.value.body) ? commitsRes.value.body.length : null);
    }
    if (contentsRes.status === "fulfilled" && Array.isArray(contentsRes.value.body)) {
      topLevelFiles = contentsRes.value.body.map((f) => f.name);
    }
    if (releaseRes.status === "fulfilled" && Array.isArray(releaseRes.value.body)) {
      // Pick the newest non-draft release (includes alpha/beta prereleases — age-neutral).
      const rel = releaseRes.value.body.find((r) => !r.draft && r.tag_name);
      if (rel) {
        const assets = Array.isArray(rel.assets)
          ? rel.assets.map((a) => ({ name: a.name, url: a.browser_download_url, size: a.size }))
          : [];
        latestRelease = {
          tag: rel.tag_name,
          name: rel.name || rel.tag_name,
          prerelease: Boolean(rel.prerelease),
          publishedAt: rel.published_at ? rel.published_at.slice(0, 10) : null,
          url: rel.html_url,
          assets,
          packageTypes: detectReleasePackageTypes(assets),
        };
      }
    }
  }

  result.commitCount = commitCount;
  result.topLevelFiles = topLevelFiles;
  result.latestRelease = latestRelease;

  const hasSourceStructure = topLevelFiles.some((f) =>
    /^(src|app|cmd|pkg|lib|internal|frontend|backend|desktop|client|server|Cargo\.toml|package\.json|pyproject\.toml|go\.mod|CMakeLists\.txt|meson\.build|Makefile|Dockerfile|compose\.ya?ml|docker-compose\.ya?ml)$/i.test(f),
  );
  if (latestRelease) {
    result.proofOfLife = "Shipped release";
  } else if ((commitCount === null || commitCount >= 5) && (topLevelFiles.length === 0 || hasSourceStructure)) {
    result.proofOfLife = "Early prototype";
  } else {
    result.proofOfLife = "Suspect / thin";
  }

  // Full README fetch
  let readmeText = "";
  let readmeUrl = null;
  if (ghReady) {
    try {
      const { body: rd } = await ghApi(`${baseEndpoint}/readme`);
      if (rd?.content) {
        readmeText = Buffer.from(rd.content, "base64").toString("utf8");
        readmeUrl = rd.html_url || rd.download_url || null;
      }
    } catch {
      // fall back to raw
    }
  }
  if (!readmeText) {
    for (const candidate of ["README.md", "readme.md", "Readme.md", "README.MD"]) {
      const rawUrl = `https://raw.githubusercontent.com/${forge.owner}/${forge.repo}/${defaultBranch}/${candidate}`;
      const probe = await fetchText(rawUrl);
      if (probe.ok && probe.text.trim().length > 0) {
        readmeText = probe.text;
        readmeUrl = rawUrl;
        break;
      }
    }
  }

  result.readmeUrl = readmeUrl;
  result.readmeLength = readmeText.length;

  const { installBlocks } = extractInstallBlocks(readmeText, forge.canonicalUrl);
  result.installBlocks = installBlocks;
  result.bestAcquisitionType = installBlocks[0]?.acquisitionType
    || (latestRelease?.packageTypes?.length ? "Release binary/package" : null);

  result.architectureHints = detectArchitectureHints(readmeText, result.topics, topLevelFiles);

  const { media, filteredMedia } = extractMediaUrls(readmeText, forge, defaultBranch);
  result.media = downloadMediaDir && media.length > 0
    ? await downloadMediaFiles(media, downloadMediaDir, `${forge.owner}_${forge.repo}`, 3)
    : media;
  result.filteredMediaCount = filteredMedia.length;

  return result;
}

async function inspectGenericForgeRepo(forge, { downloadMediaDir = null } = {}) {
  const result = {
    url: forge.canonicalUrl,
    canonicalKey: forge.canonicalKey,
    forge: forge.forge,
    name: forge.repo,
    owner: forge.owner,
    status: "ok",
    errors: [],
  };

  let defaultBranch = "main";
  let readmeText = "";
  let licenseUrl = null;
  let licenseSnippet = null;
  let latestRelease = null;

  if (forge.forge === "codeberg") {
    const api = await fetchJson(`https://codeberg.org/api/v1/repos/${forge.owner}/${forge.repo}`);
    if (api.ok && api.json) {
      defaultBranch = api.json.default_branch || "main";
      result.description = api.json.description || "";
      result.stars = api.json.stars_count ?? null;
      result.language = api.json.language || null;
      result.archived = Boolean(api.json.archived);
      result.createdAt = api.json.created_at ? api.json.created_at.slice(0, 10) : null;
      result.pushedAt = api.json.updated_at ? api.json.updated_at.slice(0, 10) : null;
    } else {
      result.errors.push(`Codeberg API failed (${api.status})`);
    }
    const rel = await fetchJson(`https://codeberg.org/api/v1/repos/${forge.owner}/${forge.repo}/releases?limit=1`);
    if (rel.ok && Array.isArray(rel.json) && rel.json[0]) {
      const r = rel.json[0];
      const assets = (r.assets || []).map((a) => ({ name: a.name, url: a.browser_download_url, size: a.size }));
      latestRelease = { tag: r.tag_name, publishedAt: r.published_at?.slice(0, 10) || null, url: r.html_url, assets, packageTypes: detectReleasePackageTypes(assets) };
    }
    const rd = await fetchText(`https://codeberg.org/${forge.owner}/${forge.repo}/raw/branch/${defaultBranch}/README.md`);
    if (rd.ok) readmeText = rd.text;
    for (const licName of ["LICENSE", "LICENSE.md", "COPYING"]) {
      const l = await fetchText(`https://codeberg.org/${forge.owner}/${forge.repo}/raw/branch/${defaultBranch}/${licName}`, 8000);
      if (l.ok && l.text.trim().length > 20) {
        licenseUrl = l.url;
        licenseSnippet = l.text.split(/\r?\n/).slice(0, 8).join("\n").trim();
        break;
      }
    }
  } else if (forge.forge === "gitlab") {
    const encoded = encodeURIComponent(forge.repoPath);
    const api = await fetchJson(`https://gitlab.com/api/v4/projects/${encoded}?license=true`);
    if (api.ok && api.json) {
      defaultBranch = api.json.default_branch || "main";
      result.description = api.json.description || "";
      result.stars = api.json.star_count ?? null;
      result.archived = Boolean(api.json.archived);
      result.createdAt = api.json.created_at ? api.json.created_at.slice(0, 10) : null;
      result.pushedAt = api.json.last_activity_at ? api.json.last_activity_at.slice(0, 10) : null;
      if (api.json.license?.key) {
        result.license = { spdxId: api.json.license.nickname || api.json.license.name, url: api.json.license_url || null, isOsiLikely: true };
      }
    } else {
      result.errors.push(`GitLab API failed (${api.status})`);
    }
    const rd = await fetchText(`https://gitlab.com/${forge.repoPath}/-/raw/${defaultBranch}/README.md`);
    if (rd.ok) readmeText = rd.text;
    if (!result.license?.url) {
      for (const licName of ["LICENSE", "LICENSE.md", "COPYING"]) {
        const l = await fetchText(`https://gitlab.com/${forge.repoPath}/-/raw/${defaultBranch}/${licName}`, 8000);
        if (l.ok && l.text.trim().length > 20) {
          licenseUrl = l.url;
          licenseSnippet = l.text.split(/\r?\n/).slice(0, 8).join("\n").trim();
          break;
        }
      }
    }
  } else if (forge.forge === "sourcehut") {
    const rd = await fetchText(`https://git.sr.ht/${forge.owner}/${forge.repo}/blob/main/README.md`);
    if (rd.ok) readmeText = rd.text;
  }

  result.defaultBranch = defaultBranch;
  result.latestRelease = latestRelease;
  result.proofOfLife = latestRelease ? "Shipped release" : "Early prototype";
  if (!result.license) {
    result.license = { spdxId: null, url: licenseUrl, isOsiLikely: false, snippet: licenseSnippet };
  } else if (licenseSnippet) {
    result.license.snippet = licenseSnippet;
  }

  const { installBlocks } = extractInstallBlocks(readmeText, forge.canonicalUrl);
  result.installBlocks = installBlocks;
  result.bestAcquisitionType = installBlocks[0]?.acquisitionType
    || (latestRelease?.packageTypes?.length ? "Release binary/package" : null);
  result.architectureHints = detectArchitectureHints(readmeText);

  const { media, filteredMedia } = extractMediaUrls(readmeText, forge, defaultBranch);
  result.media = downloadMediaDir && media.length > 0
    ? await downloadMediaFiles(media, downloadMediaDir, `${forge.forge}_${forge.owner}_${forge.repo}`, 3)
    : media;
  result.filteredMediaCount = filteredMedia.length;

  return result;
}

export async function inspectCandidates(urls, { concurrency = 6, downloadMediaDir = null } = {}) {
  const normalized = [];
  const seen = new Set();
  for (const raw of urls) {
    const u = typeof raw === "string" ? raw : raw?.url;
    const norm = normalizeUrl(u);
    if (!norm || seen.has(norm.key)) continue;
    seen.add(norm.key);
    normalized.push({ ...norm, meta: typeof raw === "object" ? raw : {} });
  }

  const results = new Array(normalized.length);
  let cursor = 0;

  async function worker() {
    while (cursor < normalized.length) {
      const idx = cursor++;
      const item = normalized[idx];
      try {
        let inspected;
        if (item.forge?.forge === "github") {
          inspected = await inspectGitHubRepo(item.forge, { downloadMediaDir });
        } else if (item.forge) {
          inspected = await inspectGenericForgeRepo(item.forge, { downloadMediaDir });
        } else {
          inspected = {
            url: item.url,
            canonicalKey: item.key,
            forge: "web",
            name: item.meta?.name || item.url,
            status: "non-forge-url",
            note: "Inspect directly with page reader / web fetch.",
          };
        }
        if (Array.isArray(item.meta?.sources)) inspected.discoverySources = item.meta.sources;
        if (item.meta?.hnUrl) inspected.hnUrl = item.meta.hnUrl;
        results[idx] = inspected;
      } catch (err) {
        results[idx] = { url: item.url, canonicalKey: item.key, status: "error", errors: [err?.message || String(err)] };
      }
    }
  }

  const workerCount = Math.max(1, Math.min(concurrency, normalized.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return {
    generatedAt: new Date().toISOString(),
    count: results.length,
    candidates: results,
  };
}

// ---------------------------------------------------------------------------
// Interactive self-contained HTML gallery generator
// ---------------------------------------------------------------------------

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function guessMimeFromExt(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".gif") return "image/gif";
  if (ext === ".svg") return "image/svg+xml";
  return "application/octet-stream";
}

function resolveGalleryImageSrc(mediaItem, { embedImages = true } = {}) {
  const localPath = mediaItem?.localPath || mediaItem?.src;
  if (embedImages && typeof localPath === "string" && !/^https?:\/\//i.test(localPath) && !localPath.startsWith("data:")) {
    if (existsSync(localPath)) {
      const st = statSync(localPath);
      if (st.isFile() && st.size > 0 && st.size <= MAX_EMBED_BYTES) {
        const mime = guessMimeFromExt(localPath);
        const b64 = readFileSync(localPath).toString("base64");
        return `data:${mime};base64,${b64}`;
      }
    }
  }
  if (typeof mediaItem?.src === "string" && mediaItem.src.startsWith("data:image/")) {
    return mediaItem.src;
  }
  if (isSafeHttpUrl(mediaItem?.remoteUrl)) return mediaItem.remoteUrl;
  if (isSafeHttpUrl(mediaItem?.src)) return mediaItem.src;
  return "";
}

function safeHref(url) {
  return isSafeHttpUrl(url) ? escapeHtml(url) : "#";
}

export function renderGalleryHtml(spec, { embedImages = true } = {}) {
  const title = spec.title || "Software Discovery Gallery";
  const candidates = Array.isArray(spec.candidates) ? spec.candidates : [];
  const adjacent = Array.isArray(spec.adjacent) ? spec.adjacent : [];
  const exclusions = Array.isArray(spec.exclusions) ? spec.exclusions : [];
  const coverage = spec.coverage || {};
  const categoryType = spec.categoryType || "broad";
  const targetMin = Number.isFinite(spec.targetMin) ? spec.targetMin : (categoryType === "niche" ? 5 : 10);
  const qualifiedCount = candidates.length;
  const shortfall = Math.max(0, targetMin - qualifiedCount);

  const standoutCount = candidates.filter((c) => c.uiTier === "Standout UI").length;
  const archCounts = new Map();
  const installCounts = new Map();
  for (const c of candidates) {
    const a = c.architecture || "Unknown";
    archCounts.set(a, (archCounts.get(a) || 0) + 1);
    const ins = c.installType || "Unknown";
    installCounts.set(ins, (installCounts.get(ins) || 0) + 1);
  }

  // Pre-resolve media payloads for cards + lightbox data
  const resolvedCards = candidates.map((c, idx) => {
    const mediaItems = (Array.isArray(c.media) ? c.media : []).map((m) => ({
      imgSrc: resolveGalleryImageSrc(m, { embedImages }),
      remoteUrl: isSafeHttpUrl(m.remoteUrl) ? m.remoteUrl : (isSafeHttpUrl(m.src) ? m.src : ""),
      sourcePageUrl: isSafeHttpUrl(m.sourcePageUrl) ? m.sourcePageUrl : "",
      evidenceLabel: m.evidenceLabel || "Still screenshot inspected",
      provenance: m.provenance || "Published project media",
      caption: m.caption || c.name,
      versionNote: m.versionNote || "",
    })).filter((m) => m.imgSrc);

    return {
      ...c,
      rank: c.rank ?? idx + 1,
      resolvedMedia: mediaItems,
    };
  });

  const lightboxIndex = resolvedCards.map((c) => ({
    name: c.name,
    media: c.resolvedMedia.map((m) => ({
      src: m.imgSrc,
      caption: m.caption,
      provenance: m.provenance,
      evidenceLabel: m.evidenceLabel,
      versionNote: m.versionNote,
      remoteUrl: m.remoteUrl,
    })),
  }));

  const cardsHtml = resolvedCards.map((c, cardIdx) => {
    const primary = c.resolvedMedia[0];
    const uiClass = c.uiTier === "Standout UI" ? "pill-standout" : "pill-clean";
    const archClass = c.architecture === "Native" ? "pill-native" : c.architecture === "TUI" ? "pill-tui" : "pill-server";
    const proofClass = c.proofOfLife === "Shipped release" ? "pill-shipped" : "pill-proto";
    const platforms = Array.isArray(c.platforms) ? c.platforms.join(" · ") : (c.platforms || "See docs");

    const thumbsHtml = c.resolvedMedia.length > 1
      ? `<div class="thumb-strip" role="tablist" aria-label="Inspected frames for ${escapeHtml(c.name)}">${
        c.resolvedMedia.map((m, frameIdx) => `<button type="button" class="thumb-btn${frameIdx === 0 ? " active" : ""}" data-card="${cardIdx}" data-frame="${frameIdx}" title="${escapeHtml(m.caption)}"><img src="${escapeHtml(m.imgSrc)}" alt="${escapeHtml(m.caption)}" loading="lazy"></button>`).join("")
      }</div>`
      : "";

    const mediaViewport = primary
      ? `<div class="media-box">
          <button type="button" class="media-trigger" data-card="${cardIdx}" data-frame="0" aria-label="Enlarge screenshot for ${escapeHtml(c.name)}">
            <img class="card-img" id="card-img-${cardIdx}" src="${escapeHtml(primary.imgSrc)}" alt="${escapeHtml(primary.caption)}" loading="lazy">
            <span class="zoom-hint">Inspect full size</span>
          </button>
          <div class="media-meta">
            <span class="evidence-badge" id="card-ev-${cardIdx}">${escapeHtml(primary.evidenceLabel)}</span>
            <span class="media-prov">${escapeHtml(primary.provenance)}${primary.versionNote ? ` · ${escapeHtml(primary.versionNote)}` : ""}${primary.remoteUrl ? ` · <a href="${safeHref(primary.remoteUrl)}" target="_blank" rel="noopener">Source image</a>` : ""}</span>
          </div>
          ${thumbsHtml}
        </div>`
      : `<div class="media-box media-missing">No image embedded</div>`;

    const installCode = typeof c.installCommand === "string" ? c.installCommand : "";
    const installSection = installCode
      ? `<div class="install-box">
          <div class="install-head">
            <span class="install-label">Install · <strong>${escapeHtml(c.installType || "Documented")}</strong></span>
            <span class="doc-only-tag">documented, not run</span>
            <div class="install-actions">
              ${c.installSourceUrl ? `<a class="inline-link" href="${safeHref(c.installSourceUrl)}" target="_blank" rel="noopener">Supporting page ↗</a>` : ""}
              <button type="button" class="copy-btn" data-copy-idx="${cardIdx}">Copy</button>
            </div>
          </div>
          <pre class="install-pre"><code id="install-code-${cardIdx}">${escapeHtml(installCode)}</code></pre>
          ${c.installNotes ? `<p class="install-notes">${escapeHtml(c.installNotes)}</p>` : ""}
        </div>`
      : (c.installSourceUrl || c.installNotes)
        ? `<div class="install-box">
            <div class="install-head">
              <span class="install-label">Acquire · <strong>${escapeHtml(c.installType || "Release binary/package")}</strong></span>
              <span class="doc-only-tag">documented, not run</span>
              <div class="install-actions">
                ${c.installSourceUrl ? `<a class="inline-link" href="${safeHref(c.installSourceUrl)}" target="_blank" rel="noopener">Release / download page ↗</a>` : ""}
              </div>
            </div>
            ${c.installNotes ? `<p class="install-notes">${escapeHtml(c.installNotes)}</p>` : ""}
          </div>`
        : "";

    const searchHaystack = `${c.name} ${c.purpose || ""} ${c.fitNote || ""} ${c.architecture || ""} ${c.license || ""} ${c.installType || ""} ${platforms} ${c.discoverySource || ""}`.toLowerCase();

    return `<article class="card"
      data-rank="${c.rank}"
      data-ui="${escapeHtml(c.uiTier || "Clean & Functional")}"
      data-arch="${escapeHtml(c.architecture || "Unknown")}"
      data-install="${escapeHtml(c.installType || "Unknown")}"
      data-proof="${escapeHtml(c.proofOfLife || "Early prototype")}"
      data-activity="${escapeHtml(c.activityDate || "")}"
      data-search="${escapeHtml(searchHaystack)}">
      ${mediaViewport}
      <div class="card-body">
        <div class="card-top">
          <span class="rank-num">#${c.rank}</span>
          <h2 class="card-title"><a href="${safeHref(c.url)}" target="_blank" rel="noopener">${escapeHtml(c.name)}</a></h2>
          ${c.activityDate ? `<span class="activity-date">Active ${escapeHtml(c.activityDate)}</span>` : ""}
        </div>
        <div class="pill-row">
          <span class="pill ${uiClass}">${escapeHtml(c.uiTier || "Clean & Functional")}</span>
          <span class="pill ${archClass}">${escapeHtml(c.architecture || "Unknown")}</span>
          <span class="pill pill-install">${escapeHtml(c.installType || "Source build")}</span>
          <span class="pill ${proofClass}">${escapeHtml(c.proofOfLife || "Early prototype")}${c.latestRelease ? ` (${escapeHtml(c.latestRelease)})` : ""}</span>
          ${c.license ? (c.licenseUrl ? `<a class="pill pill-license" href="${safeHref(c.licenseUrl)}" target="_blank" rel="noopener">${escapeHtml(c.license)}</a>` : `<span class="pill pill-license">${escapeHtml(c.license)}</span>`) : ""}
        </div>
        <p class="purpose">${escapeHtml(c.purpose || "")}${c.fitNote ? ` ${escapeHtml(c.fitNote)}` : ""}</p>
        <dl class="facts">
          <div><dt>Local &amp; offline</dt><dd>${escapeHtml(c.offlineStatus || "Local core workflow")}</dd></div>
          <div><dt>Platforms</dt><dd>${escapeHtml(platforms)}</dd></div>
          <div><dt>Found via</dt><dd>${escapeHtml(c.discoverySource || "Discovery search")}</dd></div>
        </dl>
        ${c.uiCritique ? `<p class="ui-critique"><strong>UI notes:</strong> ${escapeHtml(c.uiCritique)}</p>` : ""}
        ${installSection}
      </div>
    </article>`;
  }).join("\n");

  const adjacentHtml = adjacent.length > 0
    ? `<section class="footer-section adjacent-section">
        <h2>Adjacent / Partial fit <span class="muted-count">(${adjacent.length} — not counted in qualified total)</span></h2>
        <p class="section-intro">Useful open-source local tools found during discovery that cover an overlapping workflow but omit a core requested requirement.</p>
        <div class="adjacent-grid">
          ${adjacent.map((a) => `<div class="adjacent-card">
            <div class="adj-head">
              <a href="${safeHref(a.url)}" target="_blank" rel="noopener"><strong>${escapeHtml(a.name)}</strong></a>
              <span class="pill pill-neutral">${escapeHtml(a.architecture || "Local")}</span>
              ${a.license ? `<span class="pill pill-license">${escapeHtml(a.license)}</span>` : ""}
            </div>
            <p>${escapeHtml(a.reason || "")}</p>
            ${a.installSourceUrl ? `<a class="inline-link" href="${safeHref(a.installSourceUrl)}" target="_blank" rel="noopener">Install reference ↗</a>` : ""}
          </div>`).join("")}
        </div>
      </section>`
    : "";

  const exclusionsHtml = exclusions.length > 0
    ? `<section class="footer-section">
        <h2>Exclusions summary</h2>
        <div class="exclusion-groups">
          ${exclusions.map((g) => `<details class="excl-group">
            <summary><strong>${escapeHtml(g.reason)}</strong> <span class="muted-count">(${Array.isArray(g.items) ? g.items.length : 0})</span></summary>
            <ul>
              ${(Array.isArray(g.items) ? g.items : []).map((it) => `<li>${it.url ? `<a href="${safeHref(it.url)}" target="_blank" rel="noopener">${escapeHtml(it.name)}</a>` : `<strong>${escapeHtml(it.name)}</strong>`}${it.note ? ` — ${escapeHtml(it.note)}` : ""}</li>`).join("")}
            </ul>
          </details>`).join("")}
        </div>
      </section>`
    : "";

  const lanes = Array.isArray(coverage.lanes) ? coverage.lanes : [];
  const coverageHtml = `<section class="footer-section">
      <h2>Search coverage ledger</h2>
      ${coverage.stoppingReason ? `<p class="section-intro"><strong>Stopping reason:</strong> ${escapeHtml(coverage.stoppingReason)}</p>` : ""}
      ${lanes.length > 0 ? `<div class="table-wrap"><table class="coverage-table">
        <thead><tr><th>Lane</th><th>Access / Outcome</th><th>Representative queries</th><th>Notes</th></tr></thead>
        <tbody>
          ${lanes.map((l) => `<tr><td>${escapeHtml(l.lane)}</td><td><span class="pill pill-neutral">${escapeHtml(l.status)}</span></td><td><code>${escapeHtml(l.queries || "")}</code></td><td>${escapeHtml(l.notes || "")}</td></tr>`).join("")}
        </tbody>
      </table></div>` : ""}
    </section>`;

  const archSummary = [...archCounts.entries()].map(([k, v]) => `${v} ${k}`).join(" · ") || "None";
  const installSummary = [...installCounts.entries()].map(([k, v]) => `${v} ${k}`).join(" · ") || "None";

  // Safe JSON serialization for inline script tag (prevent </script> breakout)
  const serializedLightbox = JSON.stringify(lightboxIndex).replace(/</g, "\\u003c");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root {
    --bg: #f6f7f9;
    --surface: #ffffff;
    --surface-2: #f0f2f5;
    --border: #dde2ea;
    --text: #161b22;
    --muted: #525d6b;
    --accent: #0f5ec9;
    --accent-soft: #e8f1fd;
    --standout-bg: #e4f6ec;
    --standout-fg: #11623a;
    --clean-bg: #edf2ff;
    --clean-fg: #26489a;
    --native-bg: #eef5e7;
    --native-fg: #2e5d18;
    --tui-bg: #f4eefc;
    --tui-fg: #58288a;
    --server-bg: #fff3e4;
    --server-fg: #8c4b00;
    --shipped-bg: #e7f5f7;
    --shipped-fg: #0d5c66;
    --proto-bg: #f5f0e6;
    --proto-fg: #6b5324;
    --code-bg: #131820;
    --code-fg: #e8eef7;
    --warn-bg: #fff8e6;
    --warn-border: #e6c675;
    --radius: 12px;
    --shadow: 0 2px 10px rgba(15, 23, 42, 0.06);
  }
  [data-theme="dark"] {
    --bg: #0e1217;
    --surface: #161c24;
    --surface-2: #1e2631;
    --border: #2c3645;
    --text: #ebf0f6;
    --muted: #98a6b8;
    --accent: #6cb0ff;
    --accent-soft: #1a2d46;
    --standout-bg: #123325;
    --standout-fg: #7ce6ad;
    --clean-bg: #1b2844;
    --clean-fg: #9ebcff;
    --native-bg: #1d3216;
    --native-fg: #9fe081;
    --tui-bg: #2c1d3d;
    --tui-fg: #cfa8ff;
    --server-bg: #382510;
    --server-fg: #ffc478;
    --shipped-bg: #103238;
    --shipped-fg: #7adbe6;
    --proto-bg: #322a1a;
    --proto-fg: #e5cb94;
    --code-bg: #0a0d12;
    --code-fg: #e8eef7;
    --warn-bg: #2a2313;
    --warn-border: #6d5824;
    --shadow: 0 2px 12px rgba(0, 0, 0, 0.35);
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
    line-height: 1.5;
  }
  a { color: var(--accent); text-decoration: none; }
  a:hover { text-decoration: underline; }
  .wrap { max-width: 1400px; margin: 0 auto; padding: 24px 20px 64px; }
  header.hero {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 22px 24px;
    box-shadow: var(--shadow);
  }
  .hero-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
  h1 { margin: 0; font-size: 1.65rem; letter-spacing: -0.02em; }
  .subtitle { margin: 8px 0 0; color: var(--muted); max-width: 85ch; font-size: 0.96rem; }
  .theme-btn {
    background: var(--surface-2);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 6px 12px;
    font-size: 0.85rem;
    cursor: pointer;
  }
  .stats-row {
    display: flex; flex-wrap: wrap; gap: 10px; margin-top: 16px;
  }
  .stat {
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 8px 12px;
    font-size: 0.85rem;
  }
  .stat strong { font-weight: 650; }
  .shortfall-banner {
    margin-top: 14px;
    padding: 10px 14px;
    border-radius: 8px;
    background: var(--warn-bg);
    border: 1px solid var(--warn-border);
    font-size: 0.9rem;
  }
  .disclaimer {
    margin-top: 14px;
    padding: 10px 14px;
    border-radius: 8px;
    background: var(--surface-2);
    border-left: 3px solid var(--accent);
    color: var(--muted);
    font-size: 0.85rem;
  }
  .controls {
    position: sticky; top: 0; z-index: 20;
    margin: 18px 0;
    padding: 12px 14px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    box-shadow: var(--shadow);
    display: flex; flex-wrap: wrap; gap: 10px; align-items: center;
  }
  .controls input[type="search"], .controls select {
    background: var(--surface-2);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 7px 11px;
    font-size: 0.88rem;
  }
  .controls input[type="search"] { flex: 1 1 200px; min-width: 170px; }
  .visible-count { margin-left: auto; font-size: 0.84rem; color: var(--muted); }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 480px), 1fr));
    gap: 20px;
  }
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    overflow: hidden;
    box-shadow: var(--shadow);
    display: flex; flex-direction: column;
  }
  .card.hidden { display: none; }
  .media-box { background: var(--surface-2); border-bottom: 1px solid var(--border); }
  .media-trigger {
    position: relative;
    display: block; width: 100%; padding: 0; border: 0; background: #0f141b;
    aspect-ratio: 16 / 10; overflow: hidden; cursor: zoom-in;
  }
  .card-img { width: 100%; height: 100%; object-fit: contain; display: block; }
  .zoom-hint {
    position: absolute; right: 10px; bottom: 10px;
    background: rgba(12, 16, 22, 0.78); color: #fff;
    padding: 3px 9px; border-radius: 999px; font-size: 0.74rem;
    opacity: 0; transition: opacity 0.15s;
  }
  .media-trigger:hover .zoom-hint, .media-trigger:focus-visible .zoom-hint { opacity: 1; }
  .media-meta {
    display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
    padding: 8px 14px; font-size: 0.78rem; color: var(--muted);
  }
  .evidence-badge {
    background: var(--surface); border: 1px solid var(--border);
    border-radius: 999px; padding: 1px 8px; font-weight: 600; color: var(--text);
  }
  .thumb-strip {
    display: flex; gap: 6px; padding: 0 14px 10px; overflow-x: auto;
  }
  .thumb-btn {
    border: 2px solid transparent; border-radius: 6px; padding: 0;
    background: #0f141b; cursor: pointer; width: 64px; height: 40px; overflow: hidden; flex: 0 0 auto;
  }
  .thumb-btn.active { border-color: var(--accent); }
  .thumb-btn img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .card-body { padding: 16px 18px 18px; display: flex; flex-direction: column; gap: 11px; flex: 1; }
  .card-top { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
  .rank-num { font-weight: 700; color: var(--muted); font-size: 0.9rem; }
  .card-title { margin: 0; font-size: 1.18rem; }
  .activity-date { margin-left: auto; font-size: 0.78rem; color: var(--muted); }
  .pill-row { display: flex; flex-wrap: wrap; gap: 6px; }
  .pill {
    display: inline-block; font-size: 0.75rem; font-weight: 600;
    padding: 2px 9px; border-radius: 999px; line-height: 1.5;
  }
  .pill-standout { background: var(--standout-bg); color: var(--standout-fg); }
  .pill-clean { background: var(--clean-bg); color: var(--clean-fg); }
  .pill-native { background: var(--native-bg); color: var(--native-fg); }
  .pill-tui { background: var(--tui-bg); color: var(--tui-fg); }
  .pill-server { background: var(--server-bg); color: var(--server-fg); }
  .pill-shipped { background: var(--shipped-bg); color: var(--shipped-fg); }
  .pill-proto { background: var(--proto-bg); color: var(--proto-fg); }
  .pill-install, .pill-license, .pill-neutral { background: var(--surface-2); color: var(--text); border: 1px solid var(--border); }
  .purpose { margin: 0; font-size: 0.93rem; }
  .facts {
    margin: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 8px 12px; padding: 9px 11px; background: var(--surface-2); border-radius: 8px; font-size: 0.82rem;
  }
  .facts dt { color: var(--muted); font-size: 0.73rem; text-transform: uppercase; letter-spacing: 0.04em; }
  .facts dd { margin: 2px 0 0; }
  .ui-critique { margin: 0; font-size: 0.86rem; color: var(--muted); }
  .ui-critique strong { color: var(--text); }
  .install-box { margin-top: auto; border: 1px solid var(--border); border-radius: 9px; overflow: hidden; }
  .install-head {
    display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
    padding: 7px 10px; background: var(--surface-2); font-size: 0.79rem;
    border-bottom: 1px solid var(--border);
  }
  .doc-only-tag {
    font-size: 0.72rem; padding: 1px 7px; border-radius: 999px;
    background: var(--warn-bg); border: 1px solid var(--warn-border); color: var(--text);
  }
  .install-actions { margin-left: auto; display: flex; align-items: center; gap: 8px; }
  .inline-link { font-size: 0.79rem; }
  .copy-btn {
    background: var(--surface); color: var(--text); border: 1px solid var(--border);
    border-radius: 6px; padding: 2px 9px; font-size: 0.76rem; cursor: pointer;
  }
  .copy-btn:hover { border-color: var(--accent); }
  .install-pre {
    margin: 0; padding: 10px 12px; background: var(--code-bg); color: var(--code-fg);
    max-height: 240px; overflow: auto; font-size: 0.8rem; line-height: 1.45;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }
  .install-notes { margin: 0; padding: 7px 11px; font-size: 0.78rem; color: var(--muted); background: var(--surface-2); border-top: 1px solid var(--border); }
  .footer-section {
    margin-top: 28px; padding: 20px 22px;
    background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
  }
  .footer-section h2 { margin: 0 0 8px; font-size: 1.15rem; }
  .muted-count { color: var(--muted); font-weight: 400; font-size: 0.9rem; }
  .section-intro { margin: 0 0 14px; color: var(--muted); font-size: 0.88rem; }
  .adjacent-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
  .adjacent-card {
    padding: 12px 14px; border: 1px dashed var(--border); border-radius: 9px; background: var(--surface-2); font-size: 0.86rem;
  }
  .adj-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 6px; }
  .adjacent-card p { margin: 0 0 6px; color: var(--muted); }
  .excl-group { border-top: 1px solid var(--border); padding: 8px 0; }
  .excl-group:first-child { border-top: 0; }
  .excl-group summary { cursor: pointer; font-size: 0.9rem; }
  .excl-group ul { margin: 8px 0 0 18px; padding: 0; font-size: 0.85rem; color: var(--muted); }
  .table-wrap { overflow-x: auto; }
  .coverage-table { width: 100%; border-collapse: collapse; font-size: 0.84rem; }
  .coverage-table th, .coverage-table td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); vertical-align: top; }
  .coverage-table th { color: var(--muted); font-weight: 600; }
  .coverage-table code { font-size: 0.78rem; }
  dialog.lightbox {
    max-width: 94vw; max-height: 92vh; padding: 0; border: 1px solid var(--border);
    border-radius: var(--radius); background: var(--surface); color: var(--text);
    box-shadow: 0 20px 60px rgba(0,0,0,0.45);
  }
  dialog.lightbox::backdrop { background: rgba(8, 12, 18, 0.78); }
  .lb-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 16px; border-bottom: 1px solid var(--border); }
  .lb-body { background: #0b0f14; display: flex; justify-content: center; align-items: center; max-height: 76vh; overflow: auto; }
  .lb-body img { max-width: 92vw; max-height: 75vh; object-fit: contain; display: block; }
  .lb-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 16px; font-size: 0.84rem; color: var(--muted); border-top: 1px solid var(--border); }
  .lb-btn { background: var(--surface-2); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 4px 10px; cursor: pointer; }
</style>
</head>
<body>
<div class="wrap">
  <header class="hero">
    <div class="hero-top">
      <div>
        <h1>${escapeHtml(title)}</h1>
        ${spec.summary ? `<p class="subtitle">${escapeHtml(spec.summary)}</p>` : ""}
      </div>
      <button type="button" class="theme-btn" id="theme-toggle">Toggle theme</button>
    </div>
    <div class="stats-row">
      <div class="stat"><strong>${qualifiedCount}</strong> qualified (${escapeHtml(categoryType)} target &ge;${targetMin})</div>
      <div class="stat"><strong>${standoutCount}</strong> Standout UI · <strong>${qualifiedCount - standoutCount}</strong> Clean &amp; Functional</div>
      <div class="stat">Architecture: <strong>${escapeHtml(archSummary)}</strong></div>
      <div class="stat">Install: <strong>${escapeHtml(installSummary)}</strong></div>
      ${spec.generatedAt ? `<div class="stat">Inspected: <strong>${escapeHtml(spec.generatedAt)}</strong></div>` : ""}
    </div>
    ${shortfall > 0 ? `<div class="shortfall-banner"><strong>Incomplete result:</strong> ${qualifiedCount} of ${targetMin} minimum qualified tools found (shortfall: ${shortfall}). Gates were not relaxed to pad the list.</div>` : ""}
    <div class="disclaimer">
      <strong>Visual &amp; install evidence note:</strong> Published screenshots and demo frames show visible interface layout and craft only — they do not prove current runtime behavior, keyboard navigation, semantic accessibility, persistence, or error recovery. All install commands below are copied verbatim from their linked source pages and are <strong>documented, not run</strong>.
    </div>
  </header>

  <div class="controls" role="region" aria-label="Filter and sort candidates">
    <input type="search" id="f-search" placeholder="Search name, features, license, platform...">
    <select id="f-ui" aria-label="Filter by UI tier">
      <option value="">All UI tiers</option>
      <option value="Standout UI">Standout UI</option>
      <option value="Clean & Functional">Clean &amp; Functional</option>
    </select>
    <select id="f-arch" aria-label="Filter by architecture">
      <option value="">All architectures</option>
      <option value="Native">Native</option>
      <option value="Local server">Local server</option>
      <option value="TUI">TUI</option>
    </select>
    <select id="f-install" aria-label="Filter by install path">
      <option value="">All install paths</option>
      <option value="CLI install">CLI install</option>
      <option value="Release binary/package">Release binary/package</option>
      <option value="Source build">Source build</option>
    </select>
    <select id="f-proof" aria-label="Filter by release status">
      <option value="">All release states</option>
      <option value="Shipped release">Shipped release</option>
      <option value="Early prototype">Early prototype</option>
    </select>
    <select id="f-sort" aria-label="Sort candidates">
      <option value="rank">Sort: Recommended</option>
      <option value="ui">Sort: UI tier</option>
      <option value="install">Sort: Install path</option>
      <option value="activity">Sort: Recent activity</option>
    </select>
    <span class="visible-count" id="visible-count">${qualifiedCount} of ${qualifiedCount} shown</span>
  </div>

  <main class="grid" id="card-grid">
    ${cardsHtml || `<p class="section-intro">No candidates met all qualification gates.</p>`}
  </main>

  ${adjacentHtml}
  ${exclusionsHtml}
  ${coverageHtml}
</div>

<dialog class="lightbox" id="lightbox">
  <div class="lb-head">
    <strong id="lb-title"></strong>
    <button type="button" class="lb-btn" id="lb-close">Close</button>
  </div>
  <div class="lb-body"><img id="lb-img" alt=""></div>
  <div class="lb-foot">
    <span id="lb-caption"></span>
    <div>
      <button type="button" class="lb-btn" id="lb-prev">Prev</button>
      <button type="button" class="lb-btn" id="lb-next">Next</button>
    </div>
  </div>
</dialog>

<script>
const GALLERY_MEDIA = ${serializedLightbox};

// Theme toggle
const root = document.documentElement;
if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
  root.setAttribute("data-theme", "dark");
}
document.getElementById("theme-toggle").addEventListener("click", () => {
  root.setAttribute("data-theme", root.getAttribute("data-theme") === "dark" ? "light" : "dark");
});

// Filters & sorting
const grid = document.getElementById("card-grid");
const cards = Array.from(grid.querySelectorAll(".card"));
const countEl = document.getElementById("visible-count");
const uiRank = { "Standout UI": 1, "Clean & Functional": 2 };
const installRank = { "CLI install": 1, "Release binary/package": 2, "Source build": 3 };

function applyFilters() {
  const q = document.getElementById("f-search").value.trim().toLowerCase();
  const ui = document.getElementById("f-ui").value;
  const arch = document.getElementById("f-arch").value;
  const inst = document.getElementById("f-install").value;
  const proof = document.getElementById("f-proof").value;
  const sortBy = document.getElementById("f-sort").value;

  const sorted = [...cards].sort((a, b) => {
    if (sortBy === "ui") return (uiRank[a.dataset.ui] || 9) - (uiRank[b.dataset.ui] || 9) || Number(a.dataset.rank) - Number(b.dataset.rank);
    if (sortBy === "install") return (installRank[a.dataset.install] || 9) - (installRank[b.dataset.install] || 9) || Number(a.dataset.rank) - Number(b.dataset.rank);
    if (sortBy === "activity") return (b.dataset.activity || "").localeCompare(a.dataset.activity || "") || Number(a.dataset.rank) - Number(b.dataset.rank);
    return Number(a.dataset.rank) - Number(b.dataset.rank);
  });

  let visible = 0;
  for (const card of sorted) {
    const match =
      (!q || (card.dataset.search || "").includes(q)) &&
      (!ui || card.dataset.ui === ui) &&
      (!arch || card.dataset.arch === arch) &&
      (!inst || card.dataset.install === inst) &&
      (!proof || card.dataset.proof === proof);
    card.classList.toggle("hidden", !match);
    if (match) visible++;
    grid.appendChild(card);
  }
  countEl.textContent = visible + " of " + cards.length + " shown";
}

for (const id of ["f-search", "f-ui", "f-arch", "f-install", "f-proof", "f-sort"]) {
  document.getElementById(id).addEventListener("input", applyFilters);
  document.getElementById(id).addEventListener("change", applyFilters);
}

// Thumbnail frame switcher
document.querySelectorAll(".thumb-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const cardIdx = Number(btn.dataset.card);
    const frameIdx = Number(btn.dataset.frame);
    const item = GALLERY_MEDIA[cardIdx]?.media?.[frameIdx];
    if (!item) return;
    const img = document.getElementById("card-img-" + cardIdx);
    const ev = document.getElementById("card-ev-" + cardIdx);
    const trigger = btn.closest(".media-box").querySelector(".media-trigger");
    img.src = item.src;
    img.alt = item.caption;
    if (ev) ev.textContent = item.evidenceLabel;
    if (trigger) trigger.dataset.frame = String(frameIdx);
    btn.parentElement.querySelectorAll(".thumb-btn").forEach((b) => b.classList.toggle("active", b === btn));
  });
});

// Copy verbatim install block
document.querySelectorAll(".copy-btn").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const code = document.getElementById("install-code-" + btn.dataset.copyIdx)?.textContent || "";
    try {
      await navigator.clipboard.writeText(code);
      btn.textContent = "Copied";
    } catch {
      const ta = document.createElement("textarea");
      ta.value = code;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      btn.textContent = "Copied";
    }
    setTimeout(() => { btn.textContent = "Copy"; }, 1400);
  });
});

// Lightbox modal
const lb = document.getElementById("lightbox");
let lbCard = 0, lbFrame = 0;

function showLightbox(cardIdx, frameIdx) {
  const entry = GALLERY_MEDIA[cardIdx];
  if (!entry || !entry.media.length) return;
  lbCard = cardIdx;
  lbFrame = ((frameIdx % entry.media.length) + entry.media.length) % entry.media.length;
  const item = entry.media[lbFrame];
  document.getElementById("lb-title").textContent = entry.name + (entry.media.length > 1 ? " (" + (lbFrame + 1) + "/" + entry.media.length + ")" : "");
  const img = document.getElementById("lb-img");
  img.src = item.src;
  img.alt = item.caption;
  document.getElementById("lb-caption").textContent = [item.evidenceLabel, item.caption, item.provenance, item.versionNote].filter(Boolean).join(" · ");
  document.getElementById("lb-prev").style.display = entry.media.length > 1 ? "" : "none";
  document.getElementById("lb-next").style.display = entry.media.length > 1 ? "" : "none";
  if (!lb.open) lb.showModal();
}

document.querySelectorAll(".media-trigger").forEach((btn) => {
  btn.addEventListener("click", () => showLightbox(Number(btn.dataset.card), Number(btn.dataset.frame || 0)));
});
document.getElementById("lb-close").addEventListener("click", () => lb.close());
document.getElementById("lb-prev").addEventListener("click", () => showLightbox(lbCard, lbFrame - 1));
document.getElementById("lb-next").addEventListener("click", () => showLightbox(lbCard, lbFrame + 1));
lb.addEventListener("click", (e) => { if (e.target === lb) lb.close(); });
</script>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// Gallery input contract
// ---------------------------------------------------------------------------

const ALLOWED_VALUES = {
  uiTier: ["Standout UI", "Clean & Functional"],
  architecture: ["Native", "Local server", "TUI"],
  installType: ["CLI install", "Release binary/package", "Source build"],
  proofOfLife: ["Shipped release", "Early prototype"],
};

export const EXAMPLE_SPEC = {
  title: "Homebrew recipe tools",
  categoryType: "niche",
  targetMin: 5,
  generatedAt: "2026-01-31",
  summary: "One or two sentences about the result.",
  candidates: [{
    name: "Example App",
    url: "https://github.com/example/app",
    purpose: "Plans a brew day and stores recipes in a local file.",
    fitNote: "Covers mash and fermentation. No water chemistry.",
    uiTier: "Clean & Functional",
    uiCritique: "What the viewed screen shows.",
    architecture: "Native",
    offlineStatus: "Works offline, local SQLite file",
    platforms: ["Linux", "Windows"],
    license: "MIT",
    licenseUrl: "https://github.com/example/app/blob/main/LICENSE",
    installType: "CLI install",
    installCommand: "cargo install example-app",
    installSourceUrl: "https://github.com/example/app#install",
    installNotes: "Needs Rust 1.80 or newer.",
    proofOfLife: "Shipped release",
    latestRelease: "v0.4.1",
    activityDate: "2026-01-12",
    discoverySource: "Show HN",
    media: [{
      src: "/absolute/path/to/downloaded/screen.png",
      remoteUrl: "https://raw.githubusercontent.com/example/app/main/docs/screen.png",
      evidenceLabel: "Still screenshot inspected",
      provenance: "README screenshot",
      caption: "Recipe editor",
    }],
  }],
  adjacent: [{ name: "Partial App", url: "https://example.org", architecture: "TUI", license: "GPL-3.0", reason: "Logs brews but cannot plan them." }],
  exclusions: [{ reason: "No open-source license", items: [{ name: "Closed App", url: "https://example.org/closed", note: "No LICENSE file." }] }],
  coverage: {
    stoppingReason: "Two different searches in a row added nothing new.",
    lanes: [{ lane: "Codeberg", status: "Indexed search", queries: "site:codeberg.org brewing", notes: "3 leads" }],
  },
};

// The renderer fills gaps with friendly defaults, so a missing fact would look like a checked one.
export function checkGallerySpec(spec) {
  const findings = [];
  if (!spec || typeof spec !== "object" || !Array.isArray(spec.candidates)) return [{ candidate: null, field: "candidates", problem: "must be a list" }];
  const seen = new Map();
  spec.candidates.forEach((c, index) => {
    const candidate = typeof c?.name === "string" && c.name.trim() ? c.name : `#${index + 1}`;
    const add = (field, problem) => findings.push({ candidate, field, problem });
    for (const field of ["name", "purpose", "license", "offlineStatus", "activityDate", "discoverySource"]) {
      if (typeof c?.[field] !== "string" || !c[field].trim()) add(field, "missing");
    }
    for (const field of ["url", "licenseUrl", "installSourceUrl"]) if (!isSafeHttpUrl(c?.[field])) add(field, "needs an http(s) link");
    for (const [field, allowed] of Object.entries(ALLOWED_VALUES)) {
      if (!allowed.includes(c?.[field])) add(field, `must be one of: ${allowed.join(", ")}`);
    }
    if (c?.installType !== "Release binary/package" && !(typeof c?.installCommand === "string" && c.installCommand.trim())) add("installCommand", "missing");
    const media = Array.isArray(c?.media) ? c.media : [];
    if (!media.some((m) => m && resolveGalleryImageSrc(m))) add("media", "needs a viewed image with a readable src or an http(s) remoteUrl");
    const key = isSafeHttpUrl(c?.url) ? normalizeUrl(c.url).key : null;
    if (key && seen.has(key)) add("url", `same project as ${seen.get(key)}`);
    else if (key) seen.set(key, candidate);
  });
  return findings;
}

// ---------------------------------------------------------------------------
// CLI entry point
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const cmd = argv[0];
  const flags = { queries: [], urls: [] };
  for (let i = 1; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--query" || a === "-q") flags.queries.push(argv[++i]);
    else if (a === "--urls") flags.urls.push(...(argv[++i] || "").split(",").map((s) => s.trim()).filter(Boolean));
    else if (a === "--in" || a === "-i") flags.in = argv[++i];
    else if (a === "--out" || a === "-o") flags.out = argv[++i];
    else if (a === "--limit") flags.limit = Number(argv[++i]);
    else if (a === "--concurrency") flags.concurrency = Number(argv[++i]);
    else if (a === "--download-media") flags.downloadMedia = argv[++i];
    else if (a === "--web-only") flags.webOnly = true;
    else if (a === "--native-pass") flags.nativePass = true;
    else if (a === "--no-embed") flags.noEmbed = true;
    else if (a === "--help" || a === "-h") flags.help = true;
    else if (!a.startsWith("-")) flags.urls.push(a);
  }
  return { cmd, flags };
}

function printHelp() {
  console.log(`discover.mjs — Zero-dependency helper for discover-software

Commands:
  harvest  --query <terms> [--query <terms2> ...] [--web-only] [--limit <n>] [--out <leads.json>]
           Search GitHub (star bands + emerging + native/TUI pass) and HN Algolia Show HN.

  inspect  [--in <leads.json> | --urls <u1,u2,...>] [--limit <n>] [--concurrency <n>]
           [--download-media <dir>] [--out <inspected.json>]
           Bulk-fetch LICENSE, full README, verbatim install/build blocks with section anchors,
           commit/release proof-of-life metadata, and resolved UI screenshot/GIF URLs.

  example  Print a sample verified.json with every field the gallery reads.

  check    --in <verified.json>
           List missing or invalid facts as JSON. Exit 0 complete, 1 findings, 2 unreadable input.

  gallery  --in <verified.json> --out <gallery.html> [--no-embed]
           Generate a self-contained interactive HTML gallery from verified candidate JSON.
`);
}

async function main() {
  const { cmd, flags } = parseArgs(process.argv.slice(2));
  if (!cmd || flags.help || cmd === "--help" || cmd === "-h") {
    printHelp();
    process.exit(0);
  }

  if (cmd === "harvest") {
    if (flags.queries.length === 0) {
      console.error("harvest requires at least one --query <terms>");
      process.exit(2);
    }
    const data = await harvestLeads({
      queries: flags.queries,
      nativePass: !flags.webOnly,
      limitPerQuery: flags.limit || 15,
    });
    const outJson = JSON.stringify(data, null, 2);
    if (flags.out) {
      mkdirSync(path.dirname(path.resolve(flags.out)), { recursive: true });
      writeFileSync(flags.out, outJson, "utf8");
      console.error(`Wrote ${data.totalUniqueLeads} unique leads to ${flags.out}`);
    } else {
      process.stdout.write(`${outJson}\n`);
    }
    return;
  }

  if (cmd === "inspect") {
    let inputs = [...flags.urls];
    if (flags.in) {
      const parsed = JSON.parse(readFileSync(flags.in, "utf8"));
      const list = Array.isArray(parsed) ? parsed : (parsed.leads || parsed.candidates || []);
      inputs.push(...list);
    }
    if (flags.limit && flags.limit > 0) inputs = inputs.slice(0, flags.limit);
    if (inputs.length === 0) {
      console.error("inspect requires --in <leads.json> or --urls <u1,u2,...>");
      process.exit(2);
    }
    const data = await inspectCandidates(inputs, {
      concurrency: flags.concurrency || 6,
      downloadMediaDir: flags.downloadMedia || null,
    });
    const outJson = JSON.stringify(data, null, 2);
    if (flags.out) {
      mkdirSync(path.dirname(path.resolve(flags.out)), { recursive: true });
      writeFileSync(flags.out, outJson, "utf8");
      console.error(`Inspected ${data.count} candidates -> ${flags.out}`);
    } else {
      process.stdout.write(`${outJson}\n`);
    }
    return;
  }

  if (cmd === "example") {
    process.stdout.write(`${JSON.stringify(EXAMPLE_SPEC, null, 2)}\n`);
    return;
  }

  if (cmd === "check") {
    let spec;
    try {
      if (!flags.in) throw new Error("check requires --in <verified.json>");
      spec = JSON.parse(readFileSync(flags.in, "utf8"));
    } catch (err) {
      console.error(err.message);
      process.exit(2);
    }
    const findings = checkGallerySpec(spec);
    process.stdout.write(`${JSON.stringify({ ok: findings.length === 0, candidates: Array.isArray(spec?.candidates) ? spec.candidates.length : 0, findings }, null, 2)}\n`);
    process.exitCode = findings.length ? 1 : 0;
    return;
  }

  if (cmd === "gallery") {
    if (!flags.in || !flags.out) {
      console.error("gallery requires --in <verified.json> and --out <gallery.html>");
      process.exit(2);
    }
    const spec = JSON.parse(readFileSync(flags.in, "utf8"));
    const html = renderGalleryHtml(spec, { embedImages: !flags.noEmbed });
    mkdirSync(path.dirname(path.resolve(flags.out)), { recursive: true });
    writeFileSync(flags.out, html, "utf8");
    console.error(`Wrote gallery HTML (${html.length} bytes) to ${flags.out}`);
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  printHelp();
  process.exit(2);
}

// Node resolves symlinks for import.meta.url but not for argv, and skills are often installed as links.
function isMainModule() {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}
if (isMainModule()) {
  main().catch((err) => {
    console.error(err?.stack || String(err));
    process.exit(1);
  });
}
