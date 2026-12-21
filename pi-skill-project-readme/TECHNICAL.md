# Technical reference: Project README

Advanced user setup, usage, compatibility, safety, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

This portable skill helps create, harmonize, audit, or update project READMEs, with optional advanced user and contributor companions that need separate approval. It adapts its guidance to repository evidence, local documentation rules, project type, and the primary reader instead of forcing every available section.

## Install or enable

This package is not installed or enabled automatically. When installation is explicitly authorized, install the published package with:

```bash
pi install npm:@firstpick/pi-skill-project-readme
```

Restart Pi if the skill does not appear in the current session. The package has no npm runtime dependencies.

### OMP local checkout

OMP 19.2.1 can discover the same portable skill from a local checkout:

```bash
omp plugin link /path/to/pi-skill-project-readme
```

This creates a user-level link, not a project-only installation. It makes the skill available across projects, so keep the checkout at that path. Start a fresh OMP session in your target repository after linking. Ask OMP to review or update that repository's README using the examples below.

To check instruction access without calling a model:

```bash
omp read skill://project-readme
```

The link and instruction read do not approve README edits, companion creation, installation in another host, or publication. The same evidence, review-only, visual, and separate companion-approval rules apply in both hosts. References bundled with the skill remain available through the linked checkout.

## Requests and inputs

Ask Pi to create, harmonize, restructure, audit, review, or update a project README. Helpful inputs include:

- the target repository or README;
- the primary audience and project type;
- repository-local documentation or writing rules;
- the requested write scope and any existing companion documents;
- verified install, run, configuration, update, rollback, and support information; and
- verified image paths, permission for agent capture, or an explicit visual opt-out when relevant.

Example:

> Harmonize this CLI project's README for end users. Keep its safe rollback instructions, verify every command against the repository, and report unsupported claims instead of guessing.

## Audience profiles

The skill distinguishes two primary profiles:

- **User-oriented:** applications, CLI/TUI tools, setup repositories, and installable products. The README stays focused on choosing, installing, configuring, using, updating, recovering, and safely removing the product. Advanced user detail belongs in `TECHNICAL.md`; development and implementation material belongs in linked API or contributor documentation.
- **Developer/library-oriented:** libraries, SDKs, APIs, frameworks, starter templates and reusable modules. The README may include the public integration surface, a minimal code example, supported runtimes, concise technical orientation, verification, and links to complete API or contributor documentation.

Repository-local policy takes precedence. The profile guides section selection; it does not override project-specific requirements.

## How the README is organized

The opening highlights one first action. Pi keeps a verified logo and useful badges near the title. For a package in a shared repository, an activity badge may cover the whole repository. **Community** links to the project’s actual support and feedback channels. **Supported platforms** can compare operating systems, browsers, runtimes or interface languages. Pi distinguishes tested combinations from declared support and skips sections without evidence.

By default, **Quick start** comes before the feature list. It groups common choices such as an in-app command and a standalone launcher under separate headings. Each path gives its own requirements, warnings and commands. A shared example shows how to check the result and stop or reset.

**General usage** covers recurring tasks after setup. For example, a photo organizer might show how to save a naming rule, apply it to another folder and check the preview. A small tool may need only the walkthrough. For a starter template, readers try the sample before choosing what to keep, replace and validate.

For a full project, Pi aims for about 870 words across the whole README, including headings, commands and links. This leaves room for a worked example, setup choices and practical next steps. You can ask for a different length. Small tools can take less. Local rules, safety information and useful existing details can justify more. In a review, Pi checks whether a newcomer can find the first action and help by scanning the page.

For a visual app, you can feature one main view near the top with a shortcut to setup. Other workflow screenshots follow the quick start. For a library, ask for a short example that shows what a successful call returns.

A compact workflow diagram can illustrate a verified example, such as a two-row list filtered to one exported row. The instructions still work without the image. A diagram cannot replace a requested screenshot. If you want only the README edited, Pi can keep the example in text.

When a preview is available, Pi checks narrow and wide layouts, light and dark themes, keyboard navigation and readable labels. It reports what it could verify locally and any gaps. No separate design skill is required.

## Companion documents

When a README task has enough material for a deeper reference, Pi explains the proposed contents and asks separately whether to create each missing file at its exact path:

- `TECHNICAL.md` is for advanced users. It covers complete commands, settings, runtime requirements, compatibility, data locations, privacy controls, updates, recovery, and troubleshooting.
- `DEVELOPMENT.md` is for contributors. It holds implementation, architecture, interfaces, development, tests, and maintenance information.

You can approve either file, both, or neither. Approval for one never approves the other. An earlier explicit approval for the same file and scope can be reused without repeating the question. A README request, a local rule, or an unanswered or cancelled dialog is not approval. Pi does not create empty documents or files that merely duplicate existing guidance.

Existing companions can be linked, but are not overwritten or edited unless those changes are authorized. If you decline a missing file, Pi keeps verified content reachable, omits links to the absent file, and reports any move that could not be made. If that prevents compliance with local rules, it asks for a decision rather than deleting content.

Review-only requests remain read-only. They can recommend a companion but do not create one. This consent behavior is skill guidance, not a filesystem write guard.

Example:

> Harmonize the README and ask me about both companion documents. Create TECHNICAL.md only if I approve it, and leave any existing contributor guide unchanged.

## Visual products

For apps with a visual interface, Pi checks the repository for screenshots of the **Main Window** and two to four common workflows. If the workflows are unclear, Pi asks you to name them.

For missing views, you can choose any of the following options.

- Let the agent capture the running app using isolated demo or test data.
- Provide your own images or file paths.
- Explicitly skip some or all missing views.

Pi honors choices in your original request. Review-only work reports gaps without taking screenshots. Capture requires explicit approval and does not authorize installation or deployment. Pi checks screenshots for accuracy, legibility and private information before linking them with descriptive alternative text. It records the reason for omitting visuals on non-visual projects or after an opt-out.

## Check a README yourself

The skill includes a check that needs Python 3.10 or newer. Run it from the installed skill directory:

```bash
python3 scripts/check_readme.py /path/to/project/README.md
```

It reports broken relative links and heading links, unclosed code blocks, leftover placeholders, private home paths, heading problems and the word count. It changes nothing and does not use the network, so external links stay unchecked. Use `--root DIR` when links that start with `/` belong to another directory than the repository root. The exit code is 0 without findings, 1 with findings and 2 when the file cannot be read.

## Evidence and write safety

Repository evidence is the source of truth for names, commands, behavior, requirements, compatibility, links, license details, and assets. When evidence is missing or contradictory, Pi reports the gap or asks for input rather than presenting a guess as fact.

In update mode, Pi should preserve useful verified content. It moves detailed material only when repository policy requires it and a suitable destination exists and is within the authorized write scope. A newly approved companion is written and checked before original content is removed. Essential safety, privacy, compatibility, and destructive-operation warnings remain visible before affected steps.

Always review a proposed README before accepting broad restructuring, especially when existing documentation is user-authored or when commands can modify a system.

## Compatibility and limitations

- Packaged for Pi and verified for local linking and complete instruction/reference access in OMP 19.2.1 on Linux.
- Host verification covers delivery and resource discovery, not whether a model follows the instructions.
- Requires a readable project or supplied project evidence; it cannot verify inaccessible behavior.
- Does not create trustworthy badges, commands, compatibility claims, licenses, screenshots, or feature descriptions without evidence.
- Does not replace repository-local security, contribution, API, or documentation policies.
- Creating or reviewing this package does not install it, enable it, publish it, or modify other repositories.

## Troubleshooting

- **OMP cannot find the skill:** check that the linked checkout still exists, rerun the link command if it moved, and start a fresh session. The link applies across projects.

- **The result contains unresolved placeholders or gaps:** provide the requested project evidence, or explicitly approve omission where the section is optional.
- **A visual section is blocked.** If the app cannot run safely with demo data, provide an image or path, or explicitly skip that view.
- **The README feels too short.** Name a task readers should be able to complete and ask for a walkthrough with a visible result. For a starter project, ask what to keep and what to replace.
- **The README is too long:** restate the primary audience and ask Pi to relocate nonessential depth to an existing in-scope document, or approve a suitable companion when Pi asks.
- **A companion was not created:** give an explicit creation decision for that exact path and provide substantive content or repository evidence. Declined, unanswered, review-only, empty, and duplicate destinations are not created.
- **A local rule conflicts with the generic structure:** follow the repository-local rule and record the adaptation.
