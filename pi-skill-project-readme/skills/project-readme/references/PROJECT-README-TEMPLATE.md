# Project README template

Start with the shortest useful answer to three questions. **Is this for me? How do I start? What should I see?** Adapt the order to repository-local rules and the primary reader. Replace every placeholder with evidence and drop unused lines.

## Default outline

````markdown
# {{PROJECT_NAME}}

{{Who can do what with this project, and why it matters.}}

> **{{Status or limit}}** — {{What this means for the reader, if relevant.}}

[Quick start](#quick-start) · [{{Useful next task}}]({{VERIFIED_LINK}})

## What you can do

- **{{Action}}** {{Concrete benefit or decision.}}
- **{{Action}}** {{Another distinct outcome.}}

## Quick start

{{Only the requirements for this path.}}

> **Before you start** — {{Material risk and how to avoid it, when applicable.}}

```bash
{{PRIMARY_INSTALL_COMMAND}}
{{PRIMARY_RUN_COMMAND}}
```

{{FIRST_TASK}} {{EXPECTED_RESULT}}

## Next steps

- [{{Solve a common problem}}]({{VERIFIED_HELP_LINK}})
- [{{Get support}}]({{VERIFIED_SUPPORT_LINK}})
- [{{VERIFIED_LICENSE}}]({{LICENSE_PATH}})
````

Keep the opening short enough that readers can spot the first action without scrolling past a gallery. If setup is already obvious, skip the link row. When headings change, update their anchors. Use a few descriptive links, with the primary action first. A download that bypasses an essential warning should point to the safe setup instructions instead.

## Choose what earns space

- **Fit.** Name the project once. Put a decision-changing limit beside the outcome. Pick two to four distinct tasks in a natural order. For a single-purpose tool, fold the benefit into the opening and go straight to setup.
- **First use.** Give one recommended path. Use exact button labels for apps, a copyable command block without prompts for terminals, or a direct link for a hosted service. Skip installation when unnecessary. Split steps when readers must make a choice or heed a warning between them. Show what changes on screen, in a file or in the output.
- **Depth.** Show the next likely task and one common first-run fix if warranted. Group verified links for help, security reporting, contributing and support. Include the license and required credits when applicable. Link alternatives and long references where possible. Preserve useful existing material when a move is blocked.
- **Length.** Aim for roughly 200–400 words of prose for a typical project. Smaller tools can be much shorter. This is an editing aid, never a quota or a reason to drop safety, recovery, attribution, local requirements or verified content. Cut repeated explanations and empty headings first.

## Make the page easy to scan

Use one H1, short task headings, blank space between blocks and parallel bullets. Bold only the words someone would skim for. Keep a verified logo or a single row of useful badges small enough to leave the purpose prominent. Omit decorative badges, repeated navigation and a table of contents on short pages.

Prefer plain Markdown that still reads well on a phone and as source. Use a narrow table only for a real choice, such as platform and download. Keep commands copyable outside wide tables. Never put an essential instruction only in an image, color, badge or collapsed section.

## Adapt to the reader

**User-oriented.** Help readers choose and use the product. Keep implementation and contributor instructions out. For a system setup, put backup and recovery guidance before changes. For a prototype or archive, explain the limitation and the safest available next step up front.

**Developer/library-oriented.** State the supported runtime. Replace the run step with one minimal working example that uses the public interface, show its result and link to the full public API. Skip a second tutorial and internal architecture.

**Visual products.** Follow the visual asset gate in `../SKILL.md`. By default, place the following after the first success and before next steps. A single compact Main Window view can sit earlier if it explains the product better than prose and the quick start remains easy to reach. Keep the other previews after setup.

```markdown
## Main Window

![{{Screen and visible task}}]({{MAIN_WINDOW_IMAGE_PATH}})

## Common feature previews

### {{Workflow name}}

![{{Visible change}}]({{WORKFLOW_IMAGE_PATH}})

{{Short caption explaining the result.}}
```

Under one preview heading, repeat the third-level heading, image and caption for two to four representative tasks. Use descriptive alt text. Check existing assets first. Ask the user about unclear workflows and offer agent capture with explicit approval, supplied images or paths, or explicit opt-out for missing views. Review only reports gaps. Omit empty visual sections for a non-visual project or explicit opt-out.

## Worked example

This excerpt shows how to turn a list of features into a first task for someone who already has Pacsea installed. Verify the target project's own commands and behavior each time.

```markdown
# Pacsea

Search Arch Linux packages from the terminal and review changes before installing.

- **Find packages** across the official repositories and the AUR.
- **Check updates** alongside Arch news and security advisories.

## Try a search

Open `pacsea` and type `firefox`. Matching packages appear in the results list.
Select a result to see its details.
```

## Further reading and moves

Use `SECTION-DECISIONS.md` for conditional sections. Follow the consent step in ../SKILL.md before creating either companion. Use links such as `[Advanced settings](TECHNICAL.md)` or `[Contributor guide](DEVELOPMENT.md)` only when the corresponding file exists and has been verified. Omit each missing or declined destination. Keep the original information reachable until any authorized move is complete and checked.
