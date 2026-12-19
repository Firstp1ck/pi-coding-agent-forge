# DOCX for Pi and OMP

Lets your agent inspect and carefully edit Word documents while keeping validation and rollback in the workflow.

## What you can do

- Inspect Word documents without changing them.
- Render pages so layout can be checked visually.
- Stage edits to selected content through a guarded workflow.
- Compare and validate the result before saving it.
- Use the same seven document tools in Pi and OMP.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-extension-docx
```

For OMP:

```bash
omp plugin install npm:@firstpick/pi-extension-docx
```

Restart your agent after installation.

## How to use it

Give your agent the Word document and describe the change. For example:

> Inspect ./report.docx, preview replacing "Draft" with "Reviewed", then validate and save a new ./report-reviewed.docx. Keep the original unchanged.

Run `/docx-doctor` first to check local dependencies. Review staged edits before saving.

## Before you start

Document editing requires Node.js 24+, a built document engine with .NET 8, and a local renderer such as ONLYOFFICE Desktop Editors or LibreOffice for page previews. See the [setup reference](TECHNICAL.md#requirements).

Save to a new file by default. Source overwrite requires a native confirmation and creates a recovery copy. Signed, encrypted, active-content, and unsupported edits are refused. Documents and local preview artifacts can contain private information.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, configuration, compatibility, security, and troubleshooting information.

## Related packages

[Excel workbook editing](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-workbook/README.md) · [Unslop prose editing](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-unslop/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
