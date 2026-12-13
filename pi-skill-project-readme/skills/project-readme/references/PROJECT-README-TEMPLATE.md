# Project README template

Give readers a quick answer to three questions, then enough detail to try the project. **Is this for me? How do I start? What should I see?** Adapt the order to repository-local rules and the primary reader. Replace every placeholder with evidence and drop unused lines.

## Length and depth

For a full project, aim for about **870 words** of Markdown, roughly the length of the T3 Code README used as a reference. Count the whole file, including headings, links and examples, when comparing drafts. No external lookup is needed. Treat this as a guide. Honor the reader's requested length and local rules, keep small tools shorter and allow more space for essential warnings or recovery steps.

Use the space for decisions and examples. A reader should be able to choose the right setup, complete a real task, check what changed and decide what to do next without opening a separate manual. Skip any section the evidence cannot support.

## Default outline

````markdown
# {{PROJECT_NAME}}

<!-- Optional. Reuse the project's logo and verified badges. Remove unused markup and comments. -->
<p align="center">
  <img src="{{LOGO_PATH}}" alt="{{PROJECT_NAME}} logo" width="128" />
</p>

[![{{BADGE_DESCRIPTION}}]({{BADGE_URL}})]({{BADGE_TARGET}})

{{Who can do what with this project, and why it matters.}}

> **{{Status or limit — omit if none}}** — {{How this affects the reader's decision.}}

**[Quick start](#quick-start)** · [General usage](#general-usage) · [{{Guide or demo}}]({{VERIFIED_GUIDE}})

<!-- Optional. Keep only the channels the project uses. -->
## Community

[Report a bug]({{ISSUE_URL}}) · [Share an idea]({{DISCUSSION_URL}})

{{What to include and where to report sensitive issues privately.}}

<!-- Optional. Adapt the dimensions or give a single requirement in Quick start. -->
## Supported platforms

| Environment | Compatibility |
| --- | --- |
| {{SUPPORTED_ENVIRONMENT}} | {{REQUIREMENT_OR_TESTED_LIMIT}} |

## Quick start

### {{Start with the recommended setup}}

{{Only the requirements for this path.}}

> **Before you start** — {{Material risk and how to avoid it, when applicable.}}

```bash
{{PRIMARY_INSTALL_COMMAND}}
{{PRIMARY_RUN_COMMAND}}
```

### {{Alternative launch method, if available}}

{{Who should use this instead, what they need and any extra precautions.}}

```bash
{{ALTERNATIVE_LAUNCH_COMMAND}}
```

### {{Try a specific task}}

{{Starting state, sample data or language choice needed to follow the example.}}

1. {{FIRST_TASK}}
2. {{EXPECTED_RESULT}}
3. {{FOLLOW_UP_ACTION}} {{VISIBLE_CHANGE}}

{{STOP_OR_RESET}} {{What persists, if relevant.}}

## General usage

### {{COMMON_TASK}}

{{ACTION}} {{RESULT}} {{How to resume or undo it, if relevant.}}

## What you can do

- **[{{Task}}]({{VERIFIED_TASK_GUIDE}})** {{Concrete benefit or decision.}}
- **{{Task}}** {{Another distinct outcome.}}
- **{{Task}}** {{A useful choice, default or limitation.}}

## Next steps

{{A practical next decision or common first-run fix, if useful.}}

- [{{Solve a common problem}}]({{VERIFIED_HELP_LINK}})
- [{{Get support}}]({{VERIFIED_SUPPORT_LINK}})

## License

[{{VERIFIED_LICENSE}}]({{LICENSE_PATH}})
````

Keep the opening short enough that readers can spot the first action without scrolling past a gallery. Drop optional sections and their navigation links when they add no value. Preserve incoming links to existing headings. A download that bypasses an essential warning should point to the safe setup instructions instead.

## Adapt the opening

- **Logo and badges.** Use an existing project logo where the host can display it. Keep useful verified badges together beneath the title, for example the published version, license, required runtime or package ecosystem. Link each to its source or a useful destination. A repository activity badge describes the whole repository, which can include many packages. Verify its scope and avoid sending private repository names to outside services.
- **Community.** Link to the project’s actual issue tracker, feedback channel or Q&A space. Use a private reporting route for sensitive issues when available. If the project has one contact, a single link may suffice. Avoid repeating the same links in Next steps.
- **Supported platforms.** Choose the details readers need to decide whether the project will work for them. A desktop app might list operating systems, processor architectures and interface languages. A browser extension might list browsers and minimum versions. Distinguish tested combinations from declared support. Give independent lists separate rows so a language never looks exclusive to one platform.

## Choose what earns space

- **Fit.** Name the project once. Put a decision-changing limit beside the outcome. For a broad project, choose four to six distinct tasks. Give each a bold lead and one or two sentences with a concrete benefit. For a single-purpose tool, fold the benefit into the opening and go straight to setup.
- **First use.** Give one recommended path. Use exact button labels for apps, a copyable command block without prompts for terminals, or a direct link for a hosted service. Skip installation when unnecessary. Split steps when readers must make a choice or heed a warning between them. Show what changes on screen, in a file or in the output.
- **Launch choices.** Put common alternatives such as a standalone launcher inside Quick start. Label each by who needs it. Keep mutually exclusive commands in separate blocks and bring the paths together at the first shared task.
- **General usage.** Show how to repeat everyday tasks after setup. Use short examples with the action, expected result and any useful recovery step. For example, “Open **Recent**, select a saved project and check that the last folder reopens.” Keep long option lists in the reference. Merge overlapping feature bullets or skip this section if the first task covers the entire tool.
- **Depth.** Show the next likely task and one common first-run fix if warranted. Group verified links for help, security reporting, contributing and support. Omit the entire status callout unless a verified limit affects adoption. Keep verified license terms and required credits separate from task links. Omit the license heading when there is no supported content. Preserve relevant licensing warnings. Link alternatives and long references where possible. Preserve useful existing material when a move is blocked.
- **Scale.** If the first action already proves success, combine the steps. Expand with a second action when it demonstrates a useful consequence. Never add filler or cut unique details to match a word count.

## Make the page easy to scan

Use one H1. Where supported, center the title, a short outcome and a row of task links. Keep the instructions left-aligned. Give the first link a specific verb and the strongest emphasis. A starter might lead with **Run the demo**, followed by Desktop setup, Adopt the template and User guide. Let the row wrap between links on phones. If a short label breaks across lines, keep its words together with `&nbsp;` where supported. Avoid fixed widths. Use plain Markdown when the host strips HTML.

Keep the first command close to the opening. Label shell alternatives above separate fenced blocks so copying one block cannot run both. Leave prompts, sample output and explanatory prose outside the command. Show the working directory when it matters. Reserve tables for short comparisons and keep essential instructions out of collapsed sections.

### Optional workflow diagram

Use one compact visual near the worked task when it makes the example easier to predict. If a main view already does the job, keep that view alone. Skip the diagram when the text is enough.

- Sketch the input, action and result using the same verified names and values as the walkthrough. Check existing images against current defaults. If an older video shows different data, link it separately for the task it still demonstrates.
- When an asset is in scope, use a relative path in the project's documentation assets. For a self-contained static SVG, use a scalable `viewBox`, the project's colors, a quiet background and one accent on the changed row or output. Use spacing or overlap to show the relationship. Avoid scripts, remote fonts, imitation controls and details that disappear in dark mode.
- Describe the result in alt text. Keep the complete example in selectable text. Check at phone width and zoom. Enlarge key labels or drop redundant words if they become too small. If assets are out of scope or the host cannot show the diagram, use the text alone.
- A diagram explains a relationship. It cannot stand in for an actual screen or satisfy the screenshot approval rules below. In review mode, describe the opportunity without writing an asset.

## Adapt to the reader

**User-oriented.** Help readers choose and use the product. Keep implementation and contributor instructions out. For a system setup, put backup and recovery guidance before changes. For a prototype or archive, explain the limitation and the safest available next step up front.

**Developer/library-oriented.** State the supported runtime. Replace the run step with one minimal working example that uses the public interface, show its result and link to the full public API. Skip a second tutorial and internal architecture.

**Starter projects.** Show readers how to run the sample first. Explain which features carry over and which sample records or branding to replace. Group adoption steps in order, put identity or data-sharing risks before configuration and give a copyable validation command when one exists. Link to the detailed checklist.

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

A list of supported formats tells readers little about which records they will export. For this demo, a compact diagram could highlight the notebook in a two-row list and connect the search term to the exported file. Suitable alt text would be “Searching for notebook exports one CSV data row, Sample notebook with quantity 5.” The same result appears in the instructions.

```markdown
### Try a filtered export

Choose **EN** on the sign-in screen to follow these labels. Start with a fresh demo.

1. Open **Items** and search for `notebook`. **Sample notebook** has a quantity of **5**.
2. Choose **Export → As CSV**. Check that the file contains one data row for **Sample notebook**.
3. Clear the search. Open **Filters** and enter `10` in **Quantity → from**. Only **Sample folder**, with a quantity of **12**, should remain.
4. Choose **Clear filters** to see both rows again. Your account remembers column filters between visits.

Press <kbd>Ctrl</kbd> + <kbd>C</kbd> in the terminal to stop both servers. The next demo run keeps edited quantities.
```

### Smaller first task

This excerpt shows how to turn a list of features into a first task for someone who already has Pacsea installed. Verify the target project's own commands and behavior each time.

```markdown
# Pacsea

Search Arch Linux packages from the terminal and review changes before installing.

## Try a search

Open `pacsea` and type part of a package name. Matching packages appear in the results list.
Select a result to see its details.
```

## Further reading and moves

Use `SECTION-DECISIONS.md` for conditional sections. Follow the consent step in ../SKILL.md before creating either companion. Use links such as `[Advanced settings](TECHNICAL.md)` or `[Contributor guide](DEVELOPMENT.md)` only when the corresponding file exists and has been verified. Omit each missing or declined destination. Keep the original information reachable until any authorized move is complete and checked.
