# WebUI PR 46 managed startup corrections

The independent PR review reproduced five managed-start failures on `7a3db916`. The parent checked the raw native records and the affected source. Preserve ordinary startup, the published Utils dependency, retained sessions and the existing 12-second startup deadline. The WebUI-only PR remains open. The all-100 merge still requires stock OMP 19.2.1.

| Finding | Disposition and observed failure | Required result |
| --- | --- | --- |
| F1, profile selection | Accepted. The managed RPC child used the preparer's model and session directory even though HTTP selected another profile. | Bind the managed RPC child to the prepared profile. Check two distinct fixture profiles through a native launch. |
| F2, cancellation before adoption | Accepted. HTTP restored a stopping provisional tab that the supervisor subsequently removed. | A later controller discovers only eligible retained tabs and can use its retained sibling. |
| F3, concurrent cancellation | Accepted. Two callers of one handle received different results when the supervisor retired. | Concurrent and repeated cancellations of the same handle settle consistently. Perform retirement once and preserve admitted replies. |
| F4, dead initial backend | Accepted. An unconfigured stock OMP child had already exited when its handle committed. | Require a bounded native response from a requested provisional tab and check its live identity at commit. Preserve intentional empty launches. |
| F5, prepare response loss | Accepted. After the prepare response was lost an empty supervisor stayed alive through subsequent cleanup. | Bound recovery of unattached preparation state. Preserve claimed or independently adopted sessions. |

Use one GPT Sol 6.1 high writer in an isolated checkout based on the PR head. Changes belong under `pi-package-webui/` only. Keep publication, external services, consumers and the all-100 ledger outside the implementation. Add behavior-sensitive checks for each correction. Validate source, packed archive, real stock OMP/Pi and the affected retention cases in private namespaces. The parent owns integration, publication and bounded round-two reviews. The other original PR review has now returned. Its findings follow.

[Independent review](../../handoffs/omp/reviews/webui-pr46-fable-fallback-astra-r1.md)


## Independent Astra findings

The parent verified the reviewed code and the native records for all four findings. A3 duplicates F2 above and uses the same correction and successor HTTP check. A1, A2 and A4 have local fixes at `75118725` in the provider checkout.

| Finding | Disposition and regression result |
| --- | --- |
| A1, XDG session resume | Accepted. On stock OMP the listed transcript now resumes with HTTP 200 and unchanged bytes after `omp config init-xdg`. An explicit `--session-dir` takes precedence and the old XDG location returns 403. |
| A2, opening a listed skill | Accepted. The OMP resolver now returns the runtime skill collection in the shape the editor expects. The actual listed skill opened with HTTP 200 and the headless probe read its fixture text. |
| A3, cancellation before adoption | Accepted as a duplicate of F2. Both reviewers showed the successor listing a provisional tab after the child exited. |
| A4, stale Intercom conversation | Accepted. Both backends apply the existing missing-conversation rule after projecting the persisted session. The OMP request returned 404 and the Pi HTTP regression suite passed. |

Linux verification used disposable sessions and loopback model fixtures. Both original reviews requested changes. The source and archive suites and bounded reviews of the combined release tree remain outstanding. The first focused and browser runs lacked the update test environment selector in their namespace. Corrected runs used the fixture coordination directory and passed.

[Independent Astra report](../../handoffs/omp/reviews/webui-pr46-astra-r1.md)

## Second review and correction

Astra verified A1 through A4. Fable verified F1 through F5 and found one regression. At `f432e351` the supervisor probes only children owned by the launch. A stopped retained tab remains visible on both stock OMP 19.2.1 and Pi 1.6.0. Both refuse a commit when an owned child has failed the readiness requirement exercised in their applicable tests. The late cancellation of an expired, never-attached receipt can report `ENOENT` after the empty supervisor exits. The contributor guide records that limitation. The original Fable request-changes verdict stands, and the two-round review is complete.
