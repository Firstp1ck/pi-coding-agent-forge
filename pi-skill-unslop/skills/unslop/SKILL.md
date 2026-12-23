---
name: unslop
description: Edit prose so it reads like the author wrote it, without formulaic AI phrasing and without changing what it claims. Use for requested editorial work or a draft that needs substantial style revision; routine chat does not require this skill.
license: MIT
compatibility: Portable Agent Skills-style skill. Guidance only. No tools, scripts, or dependencies, and it never modifies files by itself.
---

# Unslop

Edit text so it says the same thing in the author's own voice. The author decides what the text claims. You decide only how it is said.

## What an edit must not change

- Facts, numbers, conditions, exceptions and uncertainty. Shorter is only better while "only when", "except" and "not tested" survive.
- The author's position. Never add an opinion, a personal experience, a source or a measurement. Never turn "may" into "does".
- Commands, identifiers, versions, labels, links, code and quoted text. They stay byte for byte.
- The language, the audience and the register. A specification stays precise and calm, a forum reply stays casual. Do not add slang or deliberate mess to look human.

A claim with nothing behind it, such as "significantly faster", gets the real number if the source has one. Otherwise cut it or say what is missing. Do not invent one.

## Order of work

1. Read the whole text and note what must survive.
2. If the `stop-slop` skill is installed and the text is English, run `node "<stop-slop-dir>/scripts/slopcheck.mjs" "<file>" --json` on the draft. Use the findings as places to look, not as orders.
3. Rewrite. Leave sentences alone that are already clear.
4. Compare with the original, claim by claim. Restore anything that was lost or became stronger.
5. Return the text. Add notes only for claims that need a source or a decision from the author.

## What to look for

These are the habits that survive an ordinary edit.

- **The sentence fits any project.** If it could appear unchanged in another project's docs, it says nothing here. Name the mechanism, the number or the result, or cut it. "SQL you can read" becomes "`.toSQL()` returns the exact string sent to the database".
- **Synonym cycling.** One thing, one name. Do not alternate between "job", "task" and "run" for variety.
- **Abstract nouns as jargon.** Substrate, surface, primitive, vector, wedge, scaffolding, ratchet, north star, first-class. Use the concrete word: "base", "way", "a limit that only tightens".
- **Trailing -ing clauses.** "..., ensuring consistency" and "..., highlighting the need for" add an unproven claim. State the effect with its cause, or delete.
- **Contrast for effect.** "Not just X, but Y" and "It's not X. It's Y." State Y.
- **Forced threes, false ranges.** List what exists. Two items are fine.
- **Dressed-up "is".** "Serves as", "stands as", "boasts" become "is" or "has".
- **Bold label lists.** `**Performance:** Performance improved` restates its label. Turn it into prose. A label is fine when new detail follows it.
- **Unnamed authority.** "Experts believe" needs a name, or goes.
- **Stock openings and closings.** Start with the point. Stop when it is made. No summary of a short text, no "I hope this helps".
- **Puffery and padding.** Crucial, seamless, robust, comprehensive, pivotal, delve, leverage, "in order to", "it is important to note". Delete, or use the plain word.
- **Hidden actors.** "Queries are validated" becomes "the compiler validates queries" when the actor matters.
- **Dense sentences.** If a reader has to go back, split it. One idea per sentence, but vary the length.

Default formatting (unless the author's voice, language conventions such as German punctuation, or the project's house style guide prefers otherwise—ask if instructions conflict): avoid em dashes and en dashes standing in for commas or periods; use colons to introduce lists or examples rather than joining two half-sentences; parentheses for units, references or short qualifiers are fine; sentence case headings, straight quotes, no decorative emoji.

## Example

Before:

> This pivotal release underscores our commitment to a seamless experience, delivering not just faster builds but a more intuitive workflow, although incremental builds on Windows may still fall back to a full build.

After:

> Builds are faster in this release. On Windows, an incremental build may still fall back to a full build.
>
> Note for the author: "faster" has no number, and "more intuitive workflow" names no change. Add the measurement and the change, or leave both out.

The condition about Windows stays, although the sentence got shorter. The vague claim goes to the author as a question instead of being filled with a guess.

## Source

Pattern list adapted from the `unslop` skill in [cursor/plugins](https://github.com/cursor/plugins/blob/main/pstack/skills/unslop/SKILL.md).
