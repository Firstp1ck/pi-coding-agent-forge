# WebUI PR 46 managed startup corrections

The independent PR review reproduced five managed-start failures on `7a3db916`. The parent checked the raw native records and the affected source. Preserve ordinary startup, the published Utils dependency, retained sessions and the existing 12-second startup deadline. The WebUI-only PR remains open. The all-100 merge still requires stock OMP 19.2.1.

| Finding | Disposition and observed failure | Required result |
| --- | --- | --- |
| F1, profile selection | Accepted. The managed RPC child used the preparer's model and session directory even though HTTP selected another profile. | Bind the managed RPC child to the prepared profile. Check two distinct fixture profiles through a native launch. |
| F2, cancellation before adoption | Accepted. HTTP restored a stopping provisional tab that the supervisor subsequently removed. | A later controller discovers only eligible retained tabs and can use its retained sibling. |
| F3, concurrent cancellation | Accepted. Two callers of one handle received different results when the supervisor retired. | Concurrent and repeated cancellations of the same handle settle consistently. Perform retirement once and preserve admitted replies. |
| F4, dead initial backend | Accepted. An unconfigured stock OMP child had already exited when its handle committed. | Require a bounded native response from a requested provisional tab and check its live identity at commit. Preserve intentional empty launches. |
| F5, prepare response loss | Accepted. After the prepare response was lost an empty supervisor stayed alive through subsequent cleanup. | Bound recovery of unattached preparation state. Preserve claimed or independently adopted sessions. |

Use one GPT Sol 6.1 high writer in an isolated checkout based on the PR head. Changes belong under `pi-package-webui/` only. Keep publication, external services, consumers and the all-100 ledger outside the implementation. Add behavior-sensitive checks for each correction. Validate source, packed archive, real stock OMP/Pi and the affected retention cases in private namespaces. The parent owns integration, publication and bounded round-two reviews. Reconcile the other original PR review when it returns.

[Independent review](../../handoffs/omp/reviews/webui-pr46-fable-fallback-astra-r1.md)
