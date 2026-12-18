# Pi Web UI workflows

## Workflows found

- **A · Drafts** — Leave an unsent message, resume it in the same project and send it once.
- **B · Project files** — Edit and preview a file, save it and reopen it without changing another file.

## Workflows tested

| Workflow | Evaluation |
| --- | --- |
| A · Resume after switching threads or reloading and send once, even after pressing Enter twice | PASS |
| A · Correct a folder search, draft title or prompt before sending | PASS |
| B · Recover from opening the wrong file and verify only the intended file changed | PASS |
| B · Interrupt a preview, correct the edit and verify disk contents before and after Save | PASS |
| B · Open a file in a narrow window and use More without triggering Send | FIXED |
| B · Find text without the comment bar covering the match | FIXED |
| B · Narrow and widen the window while preserving the viewer width and accurate resize limits | FIXED |
| B · Keep selection and scroll position across Settings and thread switches (automated Chromium) | FIXED |

## Potential workflows

- Cancel **Discard draft** and confirm the unsent message survives.
- Switch workspaces and recover unsaved changes through **Automatic draft**.
