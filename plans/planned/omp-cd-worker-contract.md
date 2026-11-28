# OMP directory-switch package contract

This workstream ports `pi-extension-cd` under the canonical OMP readiness plan. One isolated implementation worker owns the package; the parent owns integration and reviews.

## Scope and decisions

Preserve Pi's `/cd` and `/cd-refresh`, ranked suggestions, aliases, persistent history and conversation-preserving session forks. OMP must actually switch the active session working directory and retain its transcript. Creating a new session file or showing a success notification alone is insufficient.

Own only `pi-extension-cd/**`, ignored `handoffs/omp/pi-extension-cd.md` and ignored `reports/omp-readiness/screenshots/pi-extension-cd/`. Do not edit root plans, shared packages, other packages or lockfiles, and do not spawn children. Use the integrated pi-utils 0.3.3, raise its dependency minimum to `^0.3.3`, and bump this package's patch version. Publication remains out of scope.

Confirm actual command dispatch before selecting an OMP command name. Preserve the native host command if it collides, using `firstpick-cd` for this package in that case. Prefer a small explicit host entry or adapter over parallel directory/history implementations. Preserve the existing store format and configurable `PI_CD_HISTORY_STORE_PATH`; isolate it during all checks. Do not migrate real history or sessions.

## Verified host constraints

Installed OMP 19.2.1 exposes `SessionManager.create` and `forkFrom`; availability evidence is under `reports/omp-readiness/baseline/pending-sdk-exports/`. The matching source is `/mnt/SSD_NVME_4TB/Build/tmp/themes-omp-C1Ct/omp-src`.

OMP `SessionManager.forkFrom` is asynchronous and returns a Promise. Its public `createEmptySessionFile` creates a persisted header-only session. OMP uses private storage fields, so Pi's `fileEntries` and `_rewriteFile` fallback is not a supported OMP initialization path. OMP command-context `switchSession` accepts a session path without Pi's `withSession` callback. Confirm these semantics against the actual installed host and use public persistence APIs; do not write OMP journal records manually or treat a pending fork as a manager.

## Behavior and evidence

- Switch between two synthetic directories containing distinct marker files. The next real fixture tool read must use the target directory, and the retained provider request must contain the original main-session transcript marker.
- Exercise a persisted conversation fork and an initially empty session. Verify target session headers, source-session preservation, subsequent append, and reopen from disk. Preserve active-branch context and relevant session resources according to the host fork contract.
- Check aliases with spaces, ranked suggestions, picker selection and cancellation, relative/parent paths, nonexistent directories, already-current directories, history persistence across restart, and refresh. Record controlled switch failure or cancellation without claiming success or losing the original transcript.
- Keep Pi working through its real host, including the existing directory switch and conversation preservation. Add meaningful regression checks at the async session and host API boundary, not only source-text assertions.

Use scripted loopback model responses and fixture-only tools to observe cwd and context. No live credentials or inference, actual user sessions, shell profile execution, foreground windows, push/publish or CI. Run all checks and installation/packaging/rendering through `~/.local/bin/t3-build` with NVMe TMPDIR, disposable allowlisted HOME/XDG/workspaces and an explicit fixture history path. Disable implicit local provider discovery in fixture settings.

Inspect a real final-version archive outside the repository, confirm required runtime entries and guides are shipped, and exercise a meaningful directory switch from it without relying on ancestor node_modules. Check declared minimum first-party exports, package checks and documentation links/fences/whitespace.

Capture and inspect actual OMP PTY screenshots showing selection or switching and target-directory operation. Preserve raw bytes, exact argv/cwd/environment/status, provider requests, source/tree/archive hashes and artifact digests. State platform and host-version limits.

Commit only package files. The ignored handoff must give task identity, base/result revisions, exact changed paths, checks and results, failed attempts, omissions, evidence paths and integration guidance. Stop and report if native session semantics cannot preserve the advertised behavior safely, if a new dependency or storage migration is needed, or if required changes cross the ownership boundary.

## Reviewed disposable host prerequisite

The original implementation stopped before package edits because installed OMP rejects cross-cwd extension switches. Preserve that blocker evidence. Both requested reviewers passed the single host callback patch; source compilation, the coding-agent TypeScript check, smoke test and all six actual-host cases now pass. Evidence: `reports/omp-readiness/findings/cd-host-candidate/source-build/REPORT.md`. The only changed upstream source file is the reviewed controller.

Resume the same package workstream in its original isolated checkout, rebased or merged onto the current integration branch while preserving ignored evidence. For candidate checks use `/mnt/SSD_NVME_4TB/Build/tmp/cd-host-source-build-t_etlyof/omp-src/packages/coding-agent/dist/omp`, SHA-256 `22c6ffb14240469aad605e04dd28fb13ce9f1d518364b231298bb09e8f64625d`. This permission covers disposable candidate execution and package edits only. Never replace installed OMP or modify upstream source. Keep candidate package evidence under a distinct subfolder and retain the original blocker captures. Repeat a failing installed-host control and passing candidate behavior. Label every result by executable and digest.

Implement the package and verify its source/archive/Pi behavior against this supported callback before any installed-host decision. Document the required host fix honestly; do not claim stock OMP19.2.1 or the installed host can switch directories. Parent keeps the package blocked for installed-host acceptance until the prerequisite is actually available there. A global replacement needs separate explicit approval after package verification and review. All original ownership, preservation, evidence and stop conditions still apply.
