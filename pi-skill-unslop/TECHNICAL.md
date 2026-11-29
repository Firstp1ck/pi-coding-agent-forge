# Technical reference: Unslop

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

A Pi skill that rewrites prose to remove AI writing patterns and restore a human voice. It covers 31 numbered patterns across content, language, style, communication artifacts, filler, jargon, and plain speech.

## Install

```bash
pi install npm:@firstpick/pi-skill-unslop
```

Start a fresh Pi session, then use `/skill:unslop` or ask for a prose edit with the audience and exact strings to preserve.

### OMP local linking

OMP 19.2.1 can read this portable skill from a retained local checkout:

```bash
omp plugin link /path/to/pi-coding-agent-forge/pi-skill-unslop
omp read skill://unslop
```

The first command registers a user-level link, available from other projects under the same OMP user configuration. It does not copy the checkout. Keep the linked directory available and start a fresh OMP session after linking or updating it. Do not use `--scope project` to try to isolate this link in OMP 19.2.1; the tested host still creates a user-level link.

The read command displays the instructions without a model request or prose-file edits. In the new session, ask for an edit as in the README. Use the same user configuration when checking the skill from a second project.

## Scope and side effects

The skill is guidance only. It ships no scripts, tools, or dependencies, and loading it does not change any file. Edits happen when you ask Pi or OMP to apply them, through the host's existing file tools. Reading the instructions requires no provider credentials. Any model request follows your host's provider and privacy settings.

Use Unslop when you ask for an editorial pass or a draft needs substantial style revision. Routine chat replies follow the normal conversation style. To request an edit explicitly, use `/skill:unslop` in Pi or ask OMP to use Unslop on a specific passage.

## Two rules that override common house styles

Pattern 13 bans em dashes and every substitute for them, including parentheses, en dashes, and hyphen-as-dash. Pattern 19 replaces curly quotes with straight quotes. Both are absolute in the skill text. If your style guide requires either, state the exception in your request, because the skill will otherwise rewrite around it.

## Keeping exact strings intact

Nothing in the skill distinguishes prose from a literal. Commands, version pins, error strings, and quoted user text can all be reworded if they sit in a sentence the skill decides to rewrite. Name what must stay byte for byte:

```text
User: Unslop docs/install.md. Do not touch anything inside fenced code blocks, and keep the exact text of the two error messages I quoted.
Agent: Rewrites the prose, reports the patterns it removed, and leaves the fenced blocks and quoted errors unchanged.
```

## Example view

```text
User: Unslop this release note. It currently reads: "This pivotal release underscores our commitment to a seamless developer experience, delivering not just faster builds, but a more intuitive workflow."
Agent: Proposes "Builds are 40% faster. The config file moved to the repo root." and flags that the 40% figure needs a real measurement or should be cut.
```

Notice the second half of the reply. When a claim has no number behind it, pattern 27 asks you to supply one or drop the sentence, so the skill will surface gaps rather than invent figures.

## Compatibility

The instructions use the portable Agent Skills format. Local delivery and command discovery are checked with OMP 19.2.1 and Pi 1.6.0 on Linux. Other hosts and platforms are unverified. Reading the skill needs no network access or extra toolchain beyond the host. These checks establish instruction delivery, not writing quality or model compliance.

## Troubleshooting

If OMP cannot read `skill://unslop`, check that the linked directory still exists, repeat the link command with its absolute path, and start a fresh session. Links belong to your user configuration, so a different home or OMP configuration may not contain the link. If Pi does not show `/skill:unslop`, confirm the package is installed and restart Pi.

If a rewrite changes a literal or ignores your house style, state the exact exception in the request and review the draft before applying it. Loading guidance cannot enforce those exceptions.

## Attribution

The pattern list comes from the `unslop` skill in [cursor/plugins](https://github.com/cursor/plugins/blob/main/pstack/skills/unslop/SKILL.md), MIT licensed, copyright 2026 Lauren Tan. See [pstack/LICENSE](https://github.com/cursor/plugins/blob/main/pstack/LICENSE) upstream. This package is MIT as well, and [LICENSE](LICENSE) carries both copyright notices.
