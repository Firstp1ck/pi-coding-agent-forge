---
name: test-plan-generator
description: Plan which tests a specification, change, bug fix, migration or release needs, and which existing tests already cover it. Use when asked for a test plan, test cases or coverage gaps. Writing or running the tests is separate work.
license: MIT
---

# Test plan generator

Deliver a plan that someone else can carry out: which failures matter, the test that would catch each one, and what is already covered. Start with the test you would write first. A long list of cases nobody will run is worse than six that catch real failures.

## Prepare

Read the requirement or diff, the affected code and its existing tests. Open the tests; a matching name does not mean the assertion covers the case. Find the project's own test command and conventions. Keep existing requirement IDs.

If the expected behavior is missing or contradictory, list it as a decision for the user. Do not turn your guess into an expected result. Give the case both ways if the answer changes the test.

## Choose the cases

Ask what could go wrong that somebody would care about, then rank by damage, likelihood and how late it would be noticed. Security, accessibility or concurrency can be the top item; a category never sets the priority.

Models tend to plan many input variations and miss these, so check each one that applies:

- **Interrupted halfway:** crash, timeout or cancel after the first write. What is left behind?
- **Twice:** retry, double click, duplicate message, two writers at once.
- **Old data and old clients:** records written before the change, mixed versions during a rollout, and going back after new data exists.
- **The other path:** a second caller, bulk action, import or API route that must follow the same rule.
- **Not allowed:** wrong user or tenant, and what they learn from the error.

## Specify each test

- **Expected result from outside the code.** Take it from the spec, a worked example or a known invariant, and write the concrete value. A test that repeats the implementation's calculation passes when both are wrong.
- **Lowest level that can fail for the right reason.** Logic in a unit test, database or API behavior against the real thing, one end-to-end test for the path that matters. Say what that level cannot show. An in-memory database does not prove locking or collation.
- **One test per failure.** Repeat a scenario at another level only if it catches something else there.
- **For a bug fix:** the test must first fail on the old code with the reported symptom. A failure from missing setup does not count.
- **For performance:** give the workload, the check that results stay correct, and comparable conditions.
- **For timing:** control the order with a barrier or fake clock. Sleeps and stress loops only make a race more likely.

## Output

For a small fix, a few lines are enough. For a larger change use a table, most important first:

| Risk or requirement | Test and expected result | Level, and what it misses | Status |
| --- | --- | --- | --- |
| R3: a retried payment charges once | Send the same idempotency key twice, second call while the first is held open. One charge row, both responses carry its ID | Integration with real Postgres. Does not cover the provider's own retries | Inadequate: `test_retry` checks only the response code |
| A viewer cannot rename through bulk edit | `POST /items/bulk` as viewer with two IDs. 403, both names unchanged | API test. Does not cover the UI button | Planned |

Give each row a status: **planned**, **exists, not run**, **passed**, **failed**, **inadequate** (runs, but would not catch this) or **blocked** (say by what). If two apply, name both, such as inadequate and not run. Use passed or failed only with a result you can point to, including its revision. A requirement with a planned test is not verified.

After the table, give the order to build them in, the commands and environment needed, open decisions, and what you deliberately left out and why. Do not give a coverage percentage unless it was measured, and do not estimate one from the number of tests.

Planning does not include editing tests, installing tools or running anything that writes to a shared system.
