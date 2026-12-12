Check Agent Skills for valid frontmatter, useful routing, safe instructions and working references.

Inspect the target skill directory first. With Python 3.10+ run the bundled evaluator from this skill directory, passing an absolute path as TARGET.

```sh
python3 scripts/skill_eval.py run "$TARGET" --skip-tests --format json
```

Review reported failures and warnings against the actual workflow and references/TEST-CONVENTIONS.md. Check one expected request and one near miss. Never run untrusted tests automatically. Only omit --skip-tests after reviewing the tests and obtaining authorization for execution in isolation. Report static and executed checks separately. Evaluation grants no permission to enable or publish.
