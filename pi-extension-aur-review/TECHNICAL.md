# Technical reference: AUR Review for Pi and OMP

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

Despite its historical name, AUR Review can review changes in any active Git repository.

## Commands

- `/aur-review` — start a review of current working-tree changes.
- `/aur-review start --scope staged --origin guided-git` — review exactly the staged changes used by Guided Git.
- `/aur-review refresh` — create a fresh review after corrections.
- `/aur-review status` — show whether the reviewed changes still match.
- `/aur-review approve` — approve the unchanged reviewed snapshot after confirmation.
- `/aur-review decline` — record review comments and request corrections.
- `/aur-review close` — close the review card without approving.

## Review snapshots

Approval is tied to the exact reviewed changes. Editing, staging, or replacing relevant files makes an earlier approval stale. Run `/aur-review refresh` after corrections.

Working-tree reviews include staged, unstaged, and relevant new files. Guided Git reviews include only the staged content that would move forward to commit-message generation.

Review records are stored privately under the Pi agent directory rather than inside the reviewed repository.

## Reports

You may attach repository-relative review reports. Report files must stay inside the repository, be regular files, and remain within the displayed size and count limits.

Browser review cards show report names and metadata but do not send report contents or diffs merely to render the card.

## Guided Git behavior

When the extension is enabled, Guided Git pauses after staging and opens a manual review step.

- **Review changes** opens the Git change view.
- **Approve** advances only when the staged content is unchanged.
- **Decline** returns to staging with the review comments.
- Corrected changes must be staged and reviewed again.

The review does not stage, commit, push, or approve changes automatically. If the extension is disabled, Guided Git uses its normal staging flow without this extra gate.

## Failure behavior

Malformed, stale, closed, declined, unrelated, or wrong-tab reviews never count as approval. Missing changes, changed reports, or unreadable files stop the review safely and require a fresh snapshot.

## Host compatibility and cancellation

Pi 1.6.0 and OMP 19.2.1 are verified on Linux. Node.js 22.19 or later and Git are required. OMP uses the same `/aur-review` command, review records and Guided Git decision metadata as Pi. Install a local development copy with `omp plugin link /absolute/package`, retain that directory and restart OMP. Links are user-wide in OMP 19.2.1.

In OMP, start or refresh opens a native review menu. Choose a summary, approve the exact snapshot, decline with multiline comments, close, or finish without deciding. Approval opens a separate Yes/No dialog. Decline requires non-empty text; Escape cancels. The OMP multiline editor shows its submit key in the dialog. Decisions time out after two minutes; leaving the session, navigating its tree, clearing it or shutting down cancels an open decision. A second command is refused while a review action is in progress; retry it after the dialog finishes. Tool requests create pending reviews only.

A confirmation applies to the record it displayed. Declining from the menu also keeps the record shown when that menu opened. Replacing or refreshing that record during either step refuses the old decision, even if the Git bytes are identical. Changes to the relevant Git snapshot also refuse it. Refresh and inspect the new snapshot before deciding again.

For a staged review, inspect `git diff --cached --`; an ordinary `git diff --` shows unstaged changes instead. For a working-tree review, inspect both diffs and the contents of untracked files listed by `git ls-files --others --exclude-standard --`.

OMP RPC, ACP and print sessions cannot approve or decline. OMP browser cards and cross-package Guided Git browser integration remain separate, unverified boundaries. The browser-card descriptions above apply to Pi WebUI.

## Storage and privacy

Records use `${PI_CODING_AGENT_DIR:-~/.pi/agent}/aur-review/v2/reviews`. OMP honors `PI_CODING_AGENT_DIR` for its own agent directory too; use it deliberately when isolating a session. Records retain repository paths, change metadata and decline comments. They do not store report contents or diff bodies. Declining sends your comments and constrained correction instructions to the selected agent; do not put secrets in those comments.

## Troubleshooting

If a review is stale or its record changed, run `/aur-review status`, inspect the diff, then `/aur-review refresh`. If approval is refused without a UI, open an interactive Pi session or OMP terminal session. If a report is rejected, choose a regular file inside the repository without an escaping symlink; at most 20 reports of 2 MiB each are supported.

Local verification uses shared utility 0.3.3. That version is not published yet; a fresh registry install of this package version must wait for it.
