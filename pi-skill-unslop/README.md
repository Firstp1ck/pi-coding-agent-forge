# Unslop

Strip the tells that make writing read as AI generated, and put a human voice back in.

## Helpful when

- A README, changelog, or blog post reads smooth but says nothing.
- A PR description is full of "crucial", "seamlessly", and "not just X, but Y".
- You pasted model output somewhere public and want it to sound like a person wrote it.

## What to share with Pi

- The file, message, or block of text to edit
- Who reads it and what you want them to do after reading
- Any house style you have to keep, such as sentence case headings or a banned-word list

## Try asking

> Unslop this README. Keep every command and version number exact, drop the marketing tone, and make the intro sound like I wrote it at my desk instead of a launch page.

## What you'll get

- A rewrite with the same meaning and fewer words
- A short list of what changed and why, such as "cut 6 em dashes" or "named the source instead of 'experts say'"
- Concrete replacements for vague claims, so "significantly faster" becomes the measured number or gets cut

## Keep in mind

Use it for editorial work or drafts that need substantial style revision. Routine chat does not require loading it. The skill edits prose, not code. It leaves identifiers, commands, and quoted material alone, and you should say so explicitly when a block must stay byte for byte.

Two rules are stricter than most style guides. It bans em dashes outright, including the parentheses and en dashes people reach for instead, and it asks for straight quotes over curly ones. Tell Pi upfront if your house style disagrees.

It also adds opinions and first person on purpose. That is the point, but it means the output is a draft to approve rather than a mechanical find and replace.

Loading the skill does not modify files. It supplies writing guidance and adds no tools or scripts. Ask the agent to propose a draft when you want to review the text before saving it.

## Install

```bash
pi install npm:@firstpick/pi-skill-unslop
```

Restart Pi if the skill does not appear in your current session.

### OMP from a local checkout

With OMP 19.2.1, link the package directory from your checkout:

```bash
omp plugin link /path/to/pi-coding-agent-forge/pi-skill-unslop
```

The link is user-level and available across projects. Keep the linked checkout in place, then start a fresh OMP session in the project where you want to use it.

You can read the guidance without asking a model to rewrite anything:

```bash
omp read skill://unslop
```

In your fresh session, try the README request above and name any commands, quotes, or version numbers that must stay exact. Delivery of the guidance does not guarantee that a model follows every rule or produces better prose.

## Source

This skill is adapted from Lauren Tan's [`unslop` skill in Cursor's `pstack` plugin](https://github.com/cursor/plugins/blob/main/pstack/skills/unslop/SKILL.md). The upstream work is available under the [MIT License](https://github.com/cursor/plugins/blob/main/pstack/LICENSE).

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Prose style checks](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-stop-slop/README.md) · [Fiction and script writing](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-package-writer/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
