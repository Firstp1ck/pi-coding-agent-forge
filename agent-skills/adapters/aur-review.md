Collect a human review decision for a specific staged or working tree diff before proceeding.

Identify repository, branch, HEAD and exact path scope. Separate staged, unstaged and untracked changes. Capture the selected diff including renames, modes and binary changes. Inspect selected untracked files separately. Redact secrets and flag anything the user cannot inspect.

Present the change and ask for approval, corrections or cancellation. Record the decision in conversation. Recheck the full snapshot including untracked content before relying on approval. Any change invalidates it. This is a manual checkpoint with no enforcement hook. Approval of the diff alone never authorizes a commit, push or release.
