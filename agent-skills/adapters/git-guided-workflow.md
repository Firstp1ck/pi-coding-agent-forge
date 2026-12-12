Guide the user from a selected Git diff to a reviewed commit message, local commit and optional push.

Check the branch, remote, status, staged changes, unstaged changes and untracked files separately. Identify ownership and ask about mixed changes. Stage only explicitly selected paths or hunks when authorized. Preserve unrelated staged content and stop if a commit would include it.

Inspect the entire staged diff, check whitespace and run relevant tests. Draft the message from that diff using repository conventions. Verify the reviewed index still matches before an authorized commit. Report the resulting SHA and remaining status. Only push to the confirmed remote and branch on explicit authorization. Never force push or bypass hooks.
