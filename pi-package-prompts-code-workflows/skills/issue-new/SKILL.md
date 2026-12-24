---
name: issue-new
description: "Draft a clean issue (GitHub primary; GitLab/Forgejo/Gitea supported) from a user perspective with clear title/body structure."
argument-hint: "<problem-or-feature-request>"
disable-model-invocation: true
license: MIT
---

Write an issue draft and return it in the reply. Do not create it on the issue tracker (GitHub, GitLab, Forgejo/Gitea, etc.). Posting needs a separate request.

Input is the text after the command, or the request in the invoking message.

If the repository has issue templates or forms (`.github/ISSUE_TEMPLATE/` on GitHub, or `.gitlab/issue_templates/`, `.forgejo/ISSUE_TEMPLATE/`, `.gitea/ISSUE_TEMPLATE/`), use their fields, title style and labels. Otherwise:

```markdown
Title: <Feature|Bug|Improvement|Doc|Question>: <what happens or what is wanted>

### Short Summary
<at most 2 sentences>

### Body
<only when details are needed>
```

- Write as the person who uses the product and hit this. The summary makes sense to a maintainer who knows nothing about the conversation.
- **Bug:** what triggers it, what happens, what was expected, and the effect on the user. The body has the shortest steps that reproduce it, the version and the exact error text. The title names the symptom: `Bug: Save stays disabled after a failed request`, not `Bug: Fix save button state`.
- **Feature or improvement:** what the user wants to get done and what is missing today. A proposed solution is one option, marked as such.
- Do not invent steps, versions, frequency or how many people are affected. Write a missing fact that a maintainer needs as `Not known yet: ...`, and ask for it in the reply. Mark a suspected cause as suspected.
- Say each thing once. Leave out private paths, names, hosts and secrets from logs.

If you can search the tracker, name an open issue about the same problem instead of only drafting a duplicate.
