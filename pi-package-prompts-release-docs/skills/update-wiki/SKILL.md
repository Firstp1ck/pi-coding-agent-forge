---
name: update-wiki
description: "Apply branch changes to wiki docs comprehensively with minimal structural churn."
disable-model-invocation: true
license: MIT
---

Bring the project's wiki in line with what the current branch changes.

1. **Find the wiki.** It can be a folder such as `wiki/` or `docs/`, a submodule, or a separate `<repo>.wiki.git` checkout. Follow the project's rules for it. If there is none or several fit, ask. Edit local files only. Pushing a wiki publishes it at once, so that needs a separate request.
2. **Find what changed for readers.** Compare with the default branch on the remote. Look for behavior, commands, options, defaults, requirements and interface labels.
3. **Find every page it touches.** Search the wiki for the old names, values and labels, including the sidebar, the start page and translated versions. One change often appears on several pages.
4. **Edit in place.** Explain a fact on one page and link to it from the others. Create a page only for a topic without a home, and add it to the navigation. Do not rename pages or headings without need, because links from outside break. If you must, fix the links inside the wiki.

Write in a steady, neutral tone for someone who arrives from a search and does not know the project's discussions. Say what the page is for, define names before you use them, and give the steps with their expected result. When behavior changed, say what readers of the older version must do differently. If the wiki documents a released version and the branch is not released, mark the difference or ask.

Verify each command, default and label against the code. Check that internal links resolve.

Reply with the pages and sections you changed, pages you left alone although they mention the topic, and anything not verified.
