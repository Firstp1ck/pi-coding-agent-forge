# Development guide: Git and PR prompts

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package contract

`commands/*.md` contains the seven canonical prompt bodies and their frontmatter. Both hosts discover them through `pi.prompts` in `package.json`. OMP 19.2.1 falls back to that manifest when no `omp` manifest exists. There is no runtime extension, host adapter, dependency, or generated alias.

Keep Pi command names and prompt policies unchanged when maintaining host compatibility. In particular, preserve the repository-root shell snippets and literal `$REPO_ROOT` references in `git-staged-msg.md`. Template substitution must replace positional arguments without treating those snippets as executable commands.

The npm file list includes all seven commands, README, TECHNICAL, DEVELOPMENT, and LICENSE. Tests remain contributor files in the repository.

## Local checks

From the repository root, use the host build launcher when available:

```bash
t3-build npm --prefix pi-package-prompts-git-pr test
t3-build npm pack ./pi-package-prompts-git-pr --dry-run --json
git diff --check -- pi-package-prompts-git-pr
```

The existing `tests/git-staged-msg.test.mjs` checks the repository-root output contract. Inspect the pack output for all seven command files and all three documentation layers. Check relative Markdown links and balanced code fences before committing.

## Host verification

Use fresh, disposable HOME, XDG configuration, cache, data, and workspace directories, with an environment allowlist. Keep temporary files on the build volume. Do not copy live authentication, sessions, settings, or memory. Install the package with `pi install /absolute/package/path` in the disposable Pi home and `omp plugin link /absolute/package/path` in the disposable OMP home. Start a fresh host process after installation.

Configure a scripted loopback provider that records the actual user request and echoes it as plain assistant text. It must never emit tool calls or contact a model. For every command, compare the complete delivered body against the source after frontmatter removal and host argument substitution. Cover no arguments, ordinary positional arguments, and quoted multiword values. Check `$@`, `$1`, and `$2` where present and retain literal shell variables. Do not execute the work described by the templates.

Check OMP interactive invocation as well as print mode because native command precedence can differ. Verify Pi expansion for all seven commands. Preserve actual requests, command arguments, exit codes, source and package-tree hashes, and raw PTY bytes. Use the repository's [terminal renderer](../dev/omp/README.md) to turn real OMP PTY captures into PNGs with pinned xterm.js 6.0.0 and headless Chromium; inspect the images. Evidence belongs under the repository's ignored `reports/omp-readiness/screenshots/pi-package-prompts-git-pr/` directory.

The verified host baseline is Linux, OMP 19.2.1, and Pi 1.6.0. Echo-provider checks prove instruction delivery and argument handling. Model obedience and actual Git, commit, and PR actions require separate authorization and evidence.
