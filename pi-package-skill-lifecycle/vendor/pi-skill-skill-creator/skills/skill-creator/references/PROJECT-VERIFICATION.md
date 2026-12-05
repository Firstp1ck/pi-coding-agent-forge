# Project verification skills

Use this mode when the user wants a reusable skill for verifying a particular application. Produce a recipe another agent can execute without this conversation. Keep the creator's reusability, evaluation, output-location, and enablement rules.

## Discover the project's verification path

Inspect repository instructions, manifests, run commands, existing tests, fixtures, and relevant requirements before asking questions. Identify the user-facing surface: UI, CLI, API, desktop/mobile app, or library. Follow the active harness's interaction and resource rules.

Reuse the project's existing commands and harnesses. Record prerequisites, the working directory, required configuration names, test data, and a readiness check that establishes a usable application. Never copy secret values. Check where data and external effects go; local code can use production services. Use isolated state and record whether concurrent instances are supported.

Choose a small set of important user journeys within the requested scope. Each needs a starting state, ordinary entry point, exact actions, and an independently justified expected outcome from requirements, a worked example, or accepted prior behavior. Include persistence or failure/recovery checks when they matter. An unknown expected outcome is a gap, not permission to copy what the implementation currently does.

Establish at least one successful journey before claiming the source procedure worked. Recurring project checks can qualify as strategic reuse without three earlier runs; record that basis honestly. If startup, permissions, or a required driver blocks execution, preserve a clearly marked incomplete draft with the blocker and unverified steps. Do not turn an unproven workflow into a verified deliverable or fix unrelated application defects without authorization.

## Capture the reusable recipe

Use a specific name such as `verify-inventory-app`, with a description that names the application and the checks it supports. Use the ordinary disabled-draft destination, or a user-selected project review directory outside discovered skill roots. A repository-owned installed location is a later review/enablement decision, not an automatic creation destination.

The draft tool supplies a scaffold; author the actual application instructions and supporting resources before handoff. Include:

- **Launch and diagnosis:** exact commands, prerequisites, usable-state detection, version/build identification, and checks for the correct owned instance, configuration, and authentication.
- **Drive:** the existing harness and real commands or stable selectors for each journey. A GUI journey must go through visible controls; direct API calls may supplement it but do not prove that UI path.
- **Evidence:** expected outcomes, how to capture the action and result, and a fresh read or restart where stored state matters. A success toast or exit code alone may be insufficient. Keep evidence redacted and separate from disposable state.
- **Cleanup:** identify and stop only processes and fixtures this run owns, including after failure. Preserve evidence and report any leftovers. Record timeouts and stopping conditions for long-running steps.

Keep a compact journey index in the skill, or linked references when details are substantial. For each journey, record its preconditions, entry point, drive instructions, expected state, and known limits. Add helper scripts only when existing project commands cannot express the procedure reliably; document and execute any new helpers.

Reference repository tests, scripts, and domain rules instead of duplicating their implementation in the skill. Use repository-relative paths with an explicit working directory. Keep machine-specific tooling in a labeled adapter only when needed.

## Prove and maintain the recipe

From clean isolated state, follow the generated instructions through launch, readiness/diagnosis, one complete journey, evidence capture, and cleanup. Confirm the evidence survives cleanup. Report the revision/environment, journey exercised, actual result, evidence location, and remaining unrun journeys. One successful journey proves that path, not the whole application or every supported platform.

Structural draft tests and evaluator results do not establish application behavior. If the target environment differs from a stand-in, name the differences and keep the target-specific checks unverified. Repair the recipe when execution exposes a gap; stop on blocked permissions or prerequisites rather than weakening expected outcomes or retrying indefinitely.

Leave the draft disabled for review. State what remains before enablement. When a relevant command, selector, or behavior changes, update the linked recipe and rerun the affected journey; keep run evidence distinct from the maintained instructions. Do not create a schedule or global installation as part of this mode.
