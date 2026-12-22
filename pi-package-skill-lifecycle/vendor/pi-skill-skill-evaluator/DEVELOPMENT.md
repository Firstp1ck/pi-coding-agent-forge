# Development guide: Skill Evaluator

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Entry points and contracts

`extensions/skill-evaluator.ts` registers both tools through the unchanged Pi manifest. Stock OMP 19.2.1 supports these registrations through manifest fallback. No separate native entry or dependency is needed. Preserve names, parameter schemas, warnings and the optional parent lifecycle-policy reference in the skill.

`skill_eval_run` accepts `skillPath`; `skill_eval_all` accepts `enabledOnly`, `cwd`, `agentDir`, `skillRoot` and `noSettings`. Both accept `format`, `jsonOutput`, `markdownOutput`, `skipTests` and `testTimeout`. Tool timeouts are rounded down to at least one second. Results retain text content and `details: { exitCode, stdout, stderr, args }`.

The subprocess runs in the package directory. The all-skills tool must pass `--cwd` from its extension context when callers omit it: otherwise an externally linked plugin searches its installation ancestry and silently omits project skills. Explicit relative cwd values resolve from the caller as before.

Actual stock OMP exec probes return `{ stdout, stderr, code, killed }`, including `code: -1, killed: true` on timeout/cancellation. Keep using `code`. Cancellation is forwarded into interpreter discovery and execution; the host owns subprocess termination.

Actual Pi 1.6.0 cancellation returned evaluator exit 143 while its Python child completed a delayed fixture write. The original 0.1.0 implementation reproduces it. Keep this host limitation separate from the caller-cwd regression; this change preserves Pi execution behavior. Two pre-existing Pi/typebox schema inference errors also remain in standalone typecheck (`format` is inferred as `unknown`).

## Evaluator and executables

`skills/skill-evaluator/scripts/skill_eval.py` owns parsing, file/routing/safety checks, Pi-bank discovery, tests and reports. JSON schema `1.0` retains `generated_at`, `scope`, `summary` and per-skill findings, metadata and recommendations. Markdown renders those findings. Exit 1 represents blocking findings; operational errors retain process failure behavior.

Tests prefer Python unittest and fall back to simple no-argument functions after zero unittest discoveries. Each runner has its own timeout. Native OMP inventory and storage migration are outside this interface.

`bin/skill_eval_run` and `bin/skill_eval_all` resolve their real paths before calling Python. Verify them through OMP-reported plugin symlinks. Ship complete `SKILL.md` and `references/TEST-CONVENTIONS.md`. The lifecycle policy remains in the enclosing bundle and is optional when linking this vendor alone.

## Contributor checks

With Python, Bun and the declared Pi/typebox peers available:

```bash
npm test
```

Managed Linux checks use the host's resource limiter before an allowlisted `env -i`, with private NVMe HOME/XDG/agent/TMPDIR. The extension regression executes real Python through Bun and checks a project outside the package installation. It is explicitly skipped without Bun; release validation must execute it.

Check real Pi and OMP provider-dispatched tools separately: valid/invalid skills, explicit roots, enabled-only filters, complete JSON/Markdown bytes, skip-tests executing nothing, selected success/failure/timeout, and cancellation without late writes. Use a synthetic loopback provider in `unshare -Urn`, never real banks or credentials. Retain commands, environments, requests/results and exit status.

Pack with `npm pack --ignore-scripts`, extract outside the checkout with explicit peer dependencies, compare every archive member with source and repeat the full suite and host operations. Both guides, executables, skill, reference and regression files ship. No first-party utility dependency is added; enclosing-bundle versioning, publication and combined loading remain parent-owned.
