# Project README template

Give readers a quick answer to three questions, then enough detail to try the project. **Is this for me? How do I start? What should I see?** Adapt the order to repository-local rules and the primary reader. Replace every placeholder with evidence and drop unused lines.

## Length and depth

For a full project, aim for about **870 words** of Markdown, roughly the length of the T3 Code README used as a reference. Count the whole file, including headings, links and examples, when comparing drafts. No external lookup is needed. Treat this as a guide. Honor the reader's requested length and local rules, keep small tools shorter and allow more space for essential warnings or recovery steps.

Use the space for decisions and examples. A reader should be able to choose the right setup, complete a real task, check what changed and decide what to do next without opening a separate manual. Skip any section the evidence cannot support.

## Default outline

````markdown
# {{PROJECT_NAME}}

{{Who can do what with this project, and why it matters.}}

> **{{Status or limit — omit if none}}** — {{How this affects the reader's decision.}}

[Quick start](#quick-start) · [{{Useful next task}}]({{VERIFIED_LINK}}) · [{{Guide or demo}}]({{VERIFIED_GUIDE}})

{{A short scenario showing the starting problem and the result.}}

## What you can do

- **{{Action}}** {{Concrete benefit or decision.}}
- **{{Action}}** {{Another distinct outcome.}}
- **{{Action}}** {{A useful choice, default or limitation.}}
- **{{Action}}** {{What the reader can do with the result.}}

## Quick start

### {{Start with the recommended setup}}

{{Only the requirements for this path.}}

> **Before you start** — {{Material risk and how to avoid it, when applicable.}}

```bash
{{PRIMARY_INSTALL_COMMAND}}
{{PRIMARY_RUN_COMMAND}}
```

### {{Try a specific task}}

1. {{FIRST_TASK}}
2. {{EXPECTED_RESULT}}
3. {{FOLLOW_UP_ACTION}} {{VISIBLE_CHANGE}}

### {{Another setup or adoption path, if needed}}

{{Who needs it, how the steps differ and what to check.}}

## Next steps

{{A practical next decision or common first-run fix, if useful.}}

- [{{Solve a common problem}}]({{VERIFIED_HELP_LINK}})
- [{{Get support}}]({{VERIFIED_SUPPORT_LINK}})

## License

[{{VERIFIED_LICENSE}}]({{LICENSE_PATH}})
````

Keep the opening short enough that readers can spot the first action without scrolling past a gallery. If setup is already obvious, skip the link row. When headings change, update their anchors. Use a few descriptive links, with the primary action first. A download that bypasses an essential warning should point to the safe setup instructions instead.

## Choose what earns space

- **Fit.** Name the project once. Put a decision-changing limit beside the outcome. For a broad project, choose four to six distinct tasks. Give each a bold lead and one or two sentences with a concrete benefit. For a single-purpose tool, fold the benefit into the opening and go straight to setup.
- **First use.** Give one recommended path. Use exact button labels for apps, a copyable command block without prompts for terminals, or a direct link for a hosted service. Skip installation when unnecessary. Split steps when readers must make a choice or heed a warning between them. Show what changes on screen, in a file or in the output.
- **Depth.** Show the next likely task and one common first-run fix if warranted. Group verified links for help, security reporting, contributing and support. Omit the entire status callout unless a verified limit affects adoption. Keep verified license terms and required credits separate from task links. Omit the license heading when there is no supported content. Preserve relevant licensing warnings. Link alternatives and long references where possible. Preserve useful existing material when a move is blocked.
- **Scale.** If the first action already proves success, combine the steps. Expand with a second action when it demonstrates a useful consequence. Never add filler or cut unique details to match a word count.

## Make the page easy to scan

When the renderer supports it, center a verified project icon, title, one-line purpose and short row of action links. Keep the body left-aligned. Otherwise use the plain Markdown opening above. Use one H1, short task headings, blank space between blocks and parallel bullets. Bold only the words someone would skim for. Keep a verified logo or a single row of useful badges small enough to leave the purpose prominent. Omit decorative badges, repeated navigation and a table of contents on short pages.

Prefer plain Markdown that still reads well on a phone and as source. Use a narrow table only for a real choice, such as platform and download. Keep commands copyable outside wide tables. Never put an essential instruction only in an image, color, badge or collapsed section.

## Adapt to the reader

**User-oriented.** Help readers choose and use the product. Keep implementation and contributor instructions out. For a system setup, put backup and recovery guidance before changes. For a prototype or archive, explain the limitation and the safest available next step up front.

**Developer/library-oriented.** State the supported runtime. Replace the run step with one minimal working example that uses the public interface, show its result and link to the full public API. Skip a second tutorial and internal architecture.

**Starter projects.** Show the sample in use before explaining what to keep and replace. Give the most important adoption decisions their own section when needed. Link to detailed setup and module contracts.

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

## Worked examples

These excerpts illustrate different levels of detail. Use only examples verified in the target repository.

### Application walkthrough

A list of supported formats tells readers little about which records they will export. This example from the template app uses two known demo records and a result the reader can check.

```markdown
### Try a filtered export

1. In a fresh demo, open **Items** and search for `notebook`.
2. Choose **Export → As CSV**. Check that the file contains one data row for **Sample notebook**.
3. Clear the search. Under **Filters**, set the minimum **Quantity** to **10**. Only **Sample folder**, with a quantity of **12**, should remain.
4. Choose **Clear filters** to see both rows again.
```

### Smaller first task

This excerpt shows how to turn a list of features into a first task for someone who already has Pacsea installed. Verify the target project's own commands and behavior each time.

```markdown
# Pacsea

Search Arch Linux packages from the terminal and review changes before installing.

- **Find packages** across the official repositories and the AUR.
- **Check updates** alongside Arch news and security advisories.

## Try a search

Open `pacsea` and type part of a package name. Matching packages appear in the results list.
Select a result to see its details.
```

## Further reading and moves

Use `SECTION-DECISIONS.md` for conditional sections. Follow the consent step in ../SKILL.md before creating either companion. Use links such as `[Advanced settings](TECHNICAL.md)` or `[Contributor guide](DEVELOPMENT.md)` only when the corresponding file exists and has been verified. Omit each missing or declined destination. Keep the original information reachable until any authorized move is complete and checked.
