# Technical reference: Specification vs implementation checker

Advanced user inputs, evidence, compatibility, and limitations.

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Install

```bash
pi install npm:@firstpick/pi-skill-spec-vs-impl-checker
```

For OMP, use a retained local checkout:

```bash
omp plugin link /path/to/pi-skill-spec-vs-impl-checker
omp read skill://spec-vs-impl-checker
```

Linking registers the checkout for your user, including when you run it from a project. Other projects can use the same skill. Keep the checkout available at its linked path and start a fresh session after linking or updating it. If you move the checkout, link its new path before starting another session.

## Compatibility and requirements

This package supplies instructions, with no runtime dependencies, executable helpers, or package-specific settings. Local delivery was checked on Linux with Pi 1.6.0 and OMP 19.2.1. OMP discovers the existing Pi skill metadata. Other host versions and operating systems have not been verified here.

You need readable requirement sources and access to the target implementation for a useful comparison. Running checks also requires the project's own tools and authorization. Successful discovery or instruction delivery establishes neither model compliance nor requirements compliance.

## Canonical source and comparison scope

Provide a specification, plan, issue, or documented promise and the implementation to compare. The skill preserves canonical identifiers and records the source version. It does not require a combined plan or named agents.

Identify whether the target includes committed, staged, unstaged, or relevant untracked changes. A committed diff alone does not describe an uncommitted implementation. Conflicting intent remains an open decision until the contract is established.

## Two evidence dimensions

Implementation can match on inspection, be partial, missing, deviated, or ambiguous. It can also be not inspected or inaccessible. A user-reported description is not direct inspection; inaccessible means an attempted read failed. Ambiguity refers to unresolved intent.

Validation records passed relevant checks, failed checks, unrun checks, inadequate tests, blocked checks, or inspection-only evidence. These gaps can coexist. An inadequate test is not made sufficient merely by running it, and a test file's existence does not prove a requirement.

## Finding content and limits

Findings connect a source requirement or realistic failure scenario to the affected code, consequence, and evidence. Scope drift is assessed separately from missing functionality. Preferences are not contract violations. A requirement is called verified only when relevant evidence against the target state supports it, with remaining limits explicit.

## Read-only operation

Comparison does not authorize a fix, tracker update, or persisted report. Authorized checks can run when useful and available, with commands, outcomes, environment, and omissions recorded. If saving is requested, use the established project record rather than global memory.

The read-only boundary is instruction guidance, not a filesystem sandbox. Checks may create caches or other artifacts, so specify which checks are authorized. Share only sources that your selected model and host may access; this package adds no separate data service or credential configuration.

## Troubleshooting

If Pi does not list the skill, confirm installation and start a fresh session. In OMP, use the read command above to distinguish missing instructions from missing access to your project. If it cannot find the skill, confirm the linked checkout still exists and link it again.

If requirements conflict, identify the canonical source before treating a difference as a defect. If code is inaccessible or a check cannot run, retain that limitation in the result. Do not replace missing evidence with a completion percentage or an unsupported verification claim.
