# Technical reference: Extended GUI review

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Invocation and scope

`review-extended` adds interactive exploratory testing. An ordinary request to
review code keeps its existing scope. Supply a target app, user goal, expected
behavior and disposable account/data when those are not available from context.
You may limit the review by feature, role, viewport, platform or time.

| Environment | Invocation / availability |
| --- | --- |
| Pi | `/skill:review-extended` after package installation or skill discovery. Skill commands must be enabled. |
| OMP | Link the package separately; `omp read skill://review-extended` shows delivered instructions. Ask the agent to use `review-extended` in a fresh session. |
| Claude Code | `/review-extended` after the shared skill is discovered. |
| Codex | `$review-extended`, or select the skill through the client. |
| Gemini / Antigravity | Ask to use the discovered `review-extended` skill through the client's supported invocation. |
| T3 Code | Skill discovery and execution follow the selected provider's environment and current runtime. |

These are instructions, not a browser driver or command extension. Exact slash
menus differ between clients. There is no mandatory test framework, runtime
dependency, automatic council or extra agent launch.

## Test depth

The agent selects representative journeys, completes them, introduces plausible
mistakes, tries recovery and verifies outcomes. Keyboard/focus, navigation,
returning users and materially different layouts are considered where relevant.
Additional probes depend on features and tools: duplicate submits, stale edits,
slow or failed requests, roles/session expiry, imports/uploads, batch work,
exports/clipboard and user-perceived performance.

The report distinguishes PASS, FAIL, BLOCKED and NOT RUN per planned check.
Overall PASS applies only to the stated reviewed scope. Missing evidence leaves
that scope incomplete; failures and missing coverage are both reported.
Accessibility, security and release certification require their own gates.

## Data and external effects

Use a disposable backend and synthetic records. The agent checks actual service
destinations before mutating; localhost alone is insufficient. It can perform
ordinary reversible tests without repeated questions once that boundary is
verified. Shared/live writes, real notifications/payments and pre-existing data
need authorization that covers the actual effects. Unsafe probes are blocked
individually so safe exploration can continue.

The review changes test data through the app but does not fix app code. It tracks
its own fixture IDs and cleans up only those resources, reporting leftovers and
restoring temporary browser fault settings. It preserves user sessions and does
not reset shared databases or services.

## Visual and platform limits

Live checks require authorized integrated/headless browser, device or native GUI
tools. Foreground desktop windows are prohibited. Runtime tool routing and
fallback rules always apply; installation does not make missing tools available.
Screenshots must be inspected and displayed using the active client's supported
mechanism. Report unavailable capture or display rather than substituting a path.

Responsive resizing is web-layout evidence, not native device, touch or virtual
keyboard coverage. An accessibility tree is not a screen-reader execution test.
Injected failures are labeled; they establish only the simulated behavior.

## Troubleshooting

If the skill is missing, confirm package installation/linking and resource
selection, then reload or start a new session. Firstpick's shared setup follows
Pi's global enabled-skill selection; a skill can exist on disk and still be
disabled in other agents. OMP links remain separate from Pi links.

If a GUI tool or account is unavailable, the report identifies blocked checks
and can continue with safe inspection. A source-only review cannot become a
passed live GUI review. Supply the missing test account, approved driver or
isolated service to unlock the affected work.
