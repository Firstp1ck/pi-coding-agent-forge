# Rewind a Web UI session from an earlier prompt

The current edit dialog opens a fork. Add two choices that instead rewind the open session and restore the edited prompt for review. Preserve the existing fork choices and the assistant error card's Retry action.

## Acceptance checks

1. The dialog has separate This session and New fork groups, a shared prompt editor, and Cancel. Both same-session actions return the edited prompt and recoverable attachments to the composer without sending. Existing unsent drafts survive.
2. The same tab and session stay open. An older user message can be selected and subsequent turns leave the active history without being deleted. Cancel and stale, busy, or unsupported sessions leave the conversation intact.
3. Keep file changes leaves the workspace untouched. Revert files too uses a genuine checkpoint from before the selected message in an eligible exclusive worktree. Missing checkpoints, shared worktrees, unrelated changes that cannot be preserved safely, and changed session identity refuse restoration without partially rewinding the chat.
4. The existing fork modes and Retry preserve their current behavior. Focused tests exercise the real session and filesystem boundaries with disposable data, and documentation explains availability and recovery.

## Execution

- Claude Opus implements in an isolated worktree based on the feature branch.
- Integrate the scoped commit and have GPT Sol review the exact feature diff, including persistence and interrupted operations.
- Verify the final candidate, record any remaining limits, and archive this plan. Keep the feature local.
