---
name: release-aur
description: Create, update, review or publish an Arch User Repository (AUR) package. Judge PKGBUILD, .SRCINFO, build and namcap evidence, then return GO or NO-GO with the exact publish command. Covers /release-aur, /release-aur-setup and AUR SSH access.
---

# Release AUR

Decide whether an AUR package is ready, on evidence from a real build. A push to AUR reaches users at once and its history cannot be rewritten, so a review ends with a verdict and never with a push.

## Get the evidence

Read `PKGBUILD`, `.install` files and `git diff HEAD` first. Every `makepkg` call, including `--printsrcinfo`, runs code from the `PKGBUILD`. Do not build a recipe you have not read.

| Situation | Run |
| --- | --- |
| Prepare a release | The user types `/release-aur plan <target>` |
| Review only | The user types `/release-aur plan <target> --no-update-release` |
| No `/release-aur` in this harness | `bash ../../aur-release-workflow.sh --plan --target <dir>` from this skill's directory |
| Script missing too | In a temporary copy: `makepkg --printsrcinfo`, `makepkg --verifysource`, `makepkg --cleanbuild`, then `namcap PKGBUILD *.pkg.tar.*` |

Plain `/release-aur plan` edits the package when upstream is newer: it sets `pkgver`, resets `pkgrel` to 1, runs `updpkgsums` and rewrites `.SRCINFO`. The script called directly does not check for a new release, so compare `pkgver` with upstream yourself. All checks build in a temporary copy.

Never run the script with `--publish` for a review. It commits and pushes without asking; only the slash command asks first.

## Judge what the checks cannot

A passing plan does not settle these:

- **Dependencies are direct and explicit, not merely transitive.** The build uses the host's installed packages, so a missing `makedepends` entry still passes. When dependencies changed or the package is new, ask for `--chroot`, or report that the clean build was not run.
- **Checksums came from the right source.** After a version bump they come from `updpkgsums`. If a checksum was entered by hand, the package is NO-GO until `updpkgsums` has run, even when `makepkg --verifysource` passes. `updpkgsums` records whatever was downloaded, so check that `source` still points to the upstream project. `SKIP` belongs to VCS sources and detached signatures.
- **`pkgrel`** is 1 after a `pkgver` bump. It rises when the package changes for users and `pkgver` does not.
- **VCS packages (`-git`) are not committed for a mere upstream `pkgver` bump.** Commit when the recipe changes.
- **Staging.** Publish stages all tracked changes plus helper files such as `*.sh`, `*.py`, `*.conf` and `*.patch`. An unrelated script or a config file with a secret in it would ship.
- **`namcap E:`** blocks. The slash command has no exception. If the user accepts a justified one, the script takes `--no-strict-namcap`. Explain relevant warnings.

## Verdict

GO needs a passed source check, build and package, no open blocker, and a staged set you have looked at. A check that did not run is SKIPPED with its reason, never PASS. A missing or stale `.SRCINFO` is a WARN, because publish regenerates it.

```markdown
## AUR Release Review — <target>

Verdict: GO / NO-GO
Confidence: NN/100

Checks:
- latest release update check: PASS/WARN/FAIL/SKIPPED
- makepkg --printsrcinfo: PASS/FAIL
- .SRCINFO sync: PASS/WARN/FAIL
- makepkg --verifysource: PASS/FAIL
- makepkg build/check/package: PASS/FAIL
- namcap: PASS/WARN/FAIL/SKIPPED
- git staging safety: PASS/FAIL
- versioning policy: PASS/FAIL

Decision:
- If GO: `/release-aur publish <target> --no-update-release`
- If NO-GO: blocking fixes in order
```

Quote the output line behind each FAIL and WARN.

## Publish

The user types the command from the verdict. Without `--no-update-release` it first bumps to any newer upstream release, and so can publish a version nobody reviewed. It repeats the checks, asks for confirmation, regenerates `.SRCINFO`, refuses build artifacts, commits and pushes to AUR `master`. Never push manually with raw `git push` unless the user explicitly bypasses the package workflow: that skips the `.SRCINFO` and staging checks.

## Create and set up

- `/release-aur create <pkgbase>` can be run again safely. It takes a missing or empty directory, a git repo, or a plain directory with a `PKGBUILD`, sets the AUR remote and runs the plan. If the `PKGBUILD` is missing, a dialog offers to let the agent write it, copy it from a path, use a Python, Rust or Go template, or add it later. `--push` also publishes after confirmation; suggest it only after a GO, or when the user accepts the risk.
- `/release-aur-setup dir [path]` sets where the package repos live.
- `/release-aur-setup source global <source>`, or `source package <pkgbase> <source>`, sets where new releases are looked up. A package entry wins over the global one. `auto` finds only GitHub projects named in the `PKGBUILD`; others need `git:<clone-url>`.
- `/release-aur-setup ssh` prepares AUR access and `status` tests it. Test an existing `Host aur.archlinux.org` entry before you create a key or edit the SSH config. A new key goes to `~/.ssh/aur`. Test it only after the user confirms that its public key is in **My Account** on AUR. AUR access works only once that test passes.

Settings are in `~/.pi/agent/release-aur/config.json` and logs in `~/.pi/agent/release-aur-logs/`.

For a disputed rule, cite the installed ArchWiki copy in `/usr/share/doc/arch-wiki/html/en/`: `AUR_submission_guidelines.html`, `.SRCINFO.html`, `Creating_packages.html`, `Arch_package_guidelines.html`. Without `arch-wiki-docs`, use the same pages on wiki.archlinux.org.
