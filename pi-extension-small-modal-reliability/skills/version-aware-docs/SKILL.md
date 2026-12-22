---
name: version-aware-docs
description: Ground code or configuration advice in the dependency version a project really has installed, using its lockfile, installed types and version-matched docs. For small or local models whose API knowledge is unreliable. Not for code without a versioned dependency.
license: MIT
compatibility: Works in any Agent Skills host. Python 3.11 or newer for the version lookup.
---

# Version-aware documentation

An example for another major version often looks right and fails at runtime. Find the installed version before using an API from memory or from a web page.

## 1. Find the exact version

```bash
python3 scripts/dep_version.py <dependency> --dir <project>
```

The path is relative to this skill's directory. The script reads npm, Cargo and Python files and lists the versions it finds. Read other lockfiles directly.

- Do not infer the version from a manifest range alone: `^4.0.0` can be any 4.x release.
- Several versions can be installed. Use the one that the changed file resolves to.
- If the lockfile and the installed copy differ, that is a conflict. Report it, because it can be the bug itself.

## 2. Find the contract

Look in this order and stop when a passage answers the question:

1. Types, source or `--help` of the installed package.
2. The changelog or documentation shipped with it.
3. Official documentation or source for that exact version or tag.

Check the feature flags too, for example Cargo features: an API can exist in the version and still be disabled. A cross-major example is a hint about names, not proof.

Do not install, upgrade or change a lockfile to get documentation.

## 3. Apply and report

Use only what the passage supports. Name the version and the place in one line, then the result:

> `zod` 3.23.8 (`package-lock.json`): `z.string().email()` is a method, see `node_modules/zod/lib/types.d.ts`. The top-level `z.email()` is from version 4.

If no source for the installed version is available, say that the advice is unverified for it. For code without an external contract, say nothing about versions.

## Pi Adapter

Only when the `reliability_*` tools are present:

- Record the result with `reliability_evidence`, action `record-dependency`: exact package and version, manifest path, source kind and ID, passage IDs. Add `lockfilePath` only for a supported npm lockfile that exists.
- Files must be real workspace files, not symlinks, and at most 2 MiB. Linked packages, virtual stores and other unsupported layouts stay unknown. The claimed passage must match the bytes that were read.
- The coding completion gate needs current dependency evidence for every external package it finds in changed static imports. Dynamic, aliased, unreadable, deleted and non-code changes need an exact-diff review instead.
- After an instruction pause, `/reliability input confirm` is the user's step.
