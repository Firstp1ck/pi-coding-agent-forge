# CD package round-two review

This is the final bounded package review round for H-1, H-2 and H-3. Original target `44b36c55`, accepted fix `a2b5dd23`, package version `0.1.5`, tree `e668d8df3f28a27a466b6bf18de108a1beaed860`. The parent independently confirmed all three findings before the original isolated worker fixed them. Read both `handoffs/omp/reviews/cd-{sol,neon}-r1.md` and `reports/omp-readiness/findings/cd-round1-parent/DISPOSITION.md`.

## Accepted fixes

- H-1 passes the live selected leaf to the native fork adapter. If the fork selected a different physical tail, public `branchWithSummary(activeLeafId, "", undefined, true)` persists the earlier branch or null root without model-visible summary text. OMP flushes before switching. Source bytes, stored tree and session resources remain intact. Pi's analogous baseline limitation was explicitly authorized at this shared boundary.
- H-2 updates completion cwd inside the committed callback and synchronizes cwd/store/status on OMP `session_switch`. Pi retains its replacement-context callback.
- H-3 tries literal direct/alias input before the existing decoded single-argument fallback, preserving apostrophes, quotes, backslashes, spaced paths and command options.

Verify these fixes and their regressions. New findings are limited to an unresolved accepted finding, a regression from its fix, or a demonstrable data-loss, security or default-access defect. Other observations are known limitations and do not open another general review round.

## Evidence and host boundary

Current package evidence is `reports/omp-readiness/screenshots/pi-extension-cd/candidate-round1-fixes/`, with `result.json`, `acceptance.json`, `artifact-sha256.json` and a verified local `firstpick-pi-extension-cd-0.1.5.tgz`. SHA-256 is `ad64a3265868bb56fb9e51f9b77007873b30e16d22502666d7a375d39320368b`. Prior 54 blocker and 227 candidate artifacts are preserved separately. Never overwrite them.

Parent verification is `reports/omp-readiness/waves/cd-round1-fixes-parent/`: thirteen command tests, eight fresh native public-branch cases, ten changed-source/334 artifact/eight archive-byte checks and independent exact-message/provider audits of source OMP, archive OMP and archive Pi. Representative target-completion and null-root PNGs were inspected. The worker's pre-fix regression fails five checks. Source/archive host flows each cover nine case groups; stock control reproduces two blocker cases. Inspect the actual data and retained failures rather than treating these counts as acceptance.

The only usable OMP runtime for the package is the reviewed private callback candidate `/mnt/SSD_NVME_4TB/Build/tmp/cd-host-source-build-t_etlyof/omp-src/packages/coding-agent/dist/omp`, SHA-256 `22c6ffb14240469aad605e04dd28fb13ce9f1d518364b231298bb09e8f64625d`. Stock `/home/firstpick/.local/bin/omp` stays unchanged and blocked, SHA-256 `e8b937f9bf023baa147bdd300ad5421af0a6ef8b1f350c47a9a93d5fca94feca`. A package pass must not be reported as installed-host readiness. Pi 1.6.0 and local unpublished pi-utils 0.3.3 are the other tested dependencies.

Use actual earlier-assistant `navigateTree` selection written before an abandoned physical-tail branch, and a null-root selection. Check complete durable context, next provider request, source hash and resources. Verify immediate completion/status after native switches and literal completion values. Preserve cancellation/veto, append/reopen, nonpersisted refusal and Pi replacement-context behavior. A fresh runtime rerun may reuse the package's explicit-output host driver in disposable scratch; it must never replace canonical evidence.

## Review execution

One fresh Sol slot and one fresh Neon slot write only their ignored `handoffs/omp/reviews/cd-{sol,neon}-r2.md`. No source, plan, host, shared dependency or canonical-evidence edits, and no children. All new tests/pack/fixtures/headless runs go through `~/.local/bin/t3-build` before an allowlisted private HOME/XDG/agent/workspace on NVMe with `PYTHONDONTWRITEBYTECODE=1` and implicit providers disabled. Use scripted loopback responses only. No live state/auth, real inference, foreground windows, global installation, push, publication or CI. Retain exact commands/statuses, failures and scratch paths. Report verdict, accepted-fix coverage and limits separately from stock-host acceptance.
