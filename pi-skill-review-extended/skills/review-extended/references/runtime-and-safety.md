# Runtime and safety

## Environment and authority

Resolve the target and relevant data/effect destinations before mutations.
Inspect configuration or deployment identity without printing connection secrets.
Evidence may include a disposable database/container name, isolated storage,
test payment mode or a verified mail/webhook capture sink. Check only services
touched by the proposed probe, including fixture setup and cleanup. Do not delay
safe read-only work because an unrelated integration is unavailable.

| Boundary | How to proceed |
| --- | --- |
| Verified disposable test state | Perform ordinary reversible tests using review-owned accounts/records. Record IDs and cleanup scope. |
| Shared staging, live service or uncertain backend | Explore safely without writes. Use mutations only when existing authorization covers the actual data and effects. Block the remaining probes with a reason. |
| Real mail, SMS, push, webhook, purchase or payment | A test record does not make the external effect reversible. Require an isolated sink/sandbox or existing informed authorization. |
| Pre-existing records, account deletion, administrative access | Use owned fixtures or permissions already granted for that exact scope. Never infer access from a visible button. |

Signup, verification, invitation and password-reset steps used to set up test
accounts are part of the effect boundary. Check their destinations before
creating fixtures. Merely naming a feature or requesting disposable accounts
does not authorize a newly discovered shared backend or real message transport.
Report that mismatch before writing. Continue through an isolated path, or ask
for authorization covering the actual destination, recipient/data scope and
external effects if the session has not already provided it.

Prefer ordinary controls and benign input. Wrong clicks may activate consequential
actions, so establish their effect boundary before testing them. Do not brute
force, enumerate real accounts, run exploit payloads, generate large files/load,
change host networking/clock, restart user services or reset databases under a
general review request. Separately authorized work follows its own policy.

Only the assigned repair agent changes application code for a verified FAIL.
The main agent maintains the [shared workflow file](workflows.md#shared-workflow-file)
between handoffs. GUI reviewers leave the checkout untouched.
Session-local request interception,
offline mode or throttling is appropriate within an owned isolated browser when
available. Distinguish blocking a request before it is sent from losing its
response after a real commit. Do not claim to have tested uncertain commits by
merely returning a mocked success or error. Restart only reviewer-owned test
processes when the approved experiment includes restart recovery.

## Driver and session ownership

Follow current tool schemas and runtime instructions. Do not install a browser
runner or choose a different driver merely because this reference mentions it.

- Browser work uses the current integrated or headless tools. Confirm the target
  answers before opening it. Use semantic locators when available and observe
  after timeouts before retrying. Do not navigate to an `about:` URL. Respect
  snapshot retry limits. If the required driver is unavailable, report what
  cannot be checked.
- Mobile work uses the runtime's device tools; do not bypass them with raw
  simulator/emulator input commands unless the user explicitly asks.
  Availability of a browser viewport does not establish mobile-device coverage.
- Desktop/native apps require an authorized background, virtual display or
  integrated driver. Never bring the user's desktop windows to the foreground.
  If only source/static inspection is possible, report live GUI checks BLOCKED.
- Avoid mutating a tab/account the user is actively driving. Use an owned session
  or the runtime's supported isolation. Never silently close another session.
- Run shared state changes sequentially. One separate GUI reviewer owns execution
  of each round’s workflows and repeats, under the active runtime's delegation
  permissions. The parent must not drive the same sessions alongside it. Pass
  ownership and cleanup responsibility explicitly; do not add parallel reviewers.
  Missing delegation or GUI access blocks execution rather than authorizing a
  different execution model. See [workflow execution](workflows.md).

### Harness adapters

- **T3 Code:** when browser work is requested, start with `preview_status`, then
  `preview_open` if needed, following the runtime's browser and fallback rules.
  For mobile devices, use `device_list`, `device_open` and its returned device
  command, then `device_screenshot`.

## Cleanup and evidence

Track fixture IDs as well as a run marker, since markers can collide. Cleanup
touches only records, files, sessions and processes this review owns, inside the
approved boundary. Do not delete by a broad text match, clear all storage, kill
unrelated processes or reset shared fixtures. Prefer the app's normal cleanup
path. Verify removal/restoration through a fresh read of the owned resources,
and check relevant pre-existing state when the experiment could affect it.
If the app's own in-scope cleanup/delete flow demonstrably fails, record a FAIL
finding as well as residue. A failed request alone may leave the commit outcome
uncertain; report that uncertainty until a fresh read settles it. If cleanup
cannot be verified, report exact known residue, uncertain state and the next
safe cleanup action.

Restore injected failures, offline/throttle settings and temporary session
changes. Close tabs opened by the review when runtime rules require it, except
when the user asked to keep them. Do not restart or stop pre-existing apps.

Use synthetic data before screenshots or diagnostic capture. Avoid recording
secrets, cookies, authorization headers, full connection strings or customer
content. Share only redacted excerpts, cropped/safe images and relevant IDs.
Never send or upload artifacts externally unless already authorized. Use the
project/runtime's permitted artifact directory and retention conventions.
