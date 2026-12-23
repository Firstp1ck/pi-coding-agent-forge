---
name: recomended
description: "Deprecated alias of recommended; use recommended. Implement the agent's latest recommendations, with optional exclusions."
argument-hint: "[exclusions: numbers, labels, or descriptions]"
disable-model-invocation: true
license: MIT
---

Implement the recommendations from your most recent relevant response.

Input is the text after the command, or the rest of the invoking message. **Everything in it is an exclusion**, by number, label or short description. It never adds scope. `2 "documentation changes"` means: implement all except number 2 and the documentation changes. Without input, implement every recommendation.

1. List what you will implement and what you will skip, with the original numbers.
2. Ask only when you cannot tell which recommendations are meant, or when an exclusion matches none or several.
3. If you offered alternatives, implement the one you recommended. Leave out what you advised against, and items that were questions or optional ideas for later.
4. If a selected item depends on an excluded one, do not pull the excluded one in. Say what is blocked.
5. Check each item against the current code first. It may be done already, or wrong on a second look. Then say so instead of implementing it.

Choosing a recommendation is not approval for external or destructive actions inside it, such as pushing, publishing, deleting data or installing global packages. Prepare those and ask.

Report by original number: done with the changed files and the observed check result, skipped by the user, or not done with the reason.
