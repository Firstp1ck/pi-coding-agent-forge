# Technical reference: PR Writing

Advanced user reference for the sources, rules, compatibility, and limits of the skill.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

## Install

```bash
pi install npm:@firstpick/pi-skill-pr-writing
```

## Using the skill

In Pi, start a fresh session after installation and invoke `/skill:pr-writing`, or ask your agent to use `pr-writing`. Share the diff, the base branch, the repository's PR template, and the verification results you have.

In OMP 19.2.1, link a local checkout:

```bash
omp plugin link /absolute/path/to/pi-skill-pr-writing
omp read skill://pr-writing
omp read skill://pr-writing/references/examples.md
```

OMP stores this link at user level, so the skill is available across projects. Keep the source checkout available at the linked path. Start a fresh OMP session after linking or updating the package. In that session, ask the agent to use `pr-writing` for a specific branch and base, with the checks you actually ran. The bundled annotated examples are available through the second read command.

The read commands display local instructions and examples without a provider or network call. Drafting text in an agent session uses that host's configured provider and may send the context you share to it. Review private diffs and logs before sharing them. The skill is guidance only. Loading it changes no repository files and runs no PR operations.

## Updating and troubleshooting

Update your linked checkout, keep it in place, and start a fresh OMP session. If you move it, run `omp plugin link` again with the new absolute path. If the skill is missing, confirm that the linked checkout exists and use `omp read skill://pr-writing` to check delivery. A successful link alone does not prove the instructions can be read.

If the examples cannot be read, check that you linked the whole package with its bundled resources. Contributor packaging checks are in [DEVELOPMENT.md](DEVELOPMENT.md).

## Where the rules come from

The rules were distilled in November 2026 from:

- 60 merged PRs by Julius Marminge and 50 by Theo Browne in [pingdotgg/t3code](https://github.com/pingdotgg/t3code)
- The merged PRs Mario Zechner authored in [earendil-works/pi](https://github.com/earendil-works/pi). Most of his work lands as direct commits, so his sample is small, and the pi `CONTRIBUTING.md` and `AGENTS.md` writing rules fill the gap.
- The T3 Code PR template and `CONTRIBUTING.md`

Both projects have since changed parts of their process. Re-check their current contribution rules before you file there.

## Precedence

1. The target repo's `CONTRIBUTING.md`, `AGENTS.md`, and PR template
2. The harness's required attribution footer, if any
3. This skill

For example, T3 Code normally accepts bug fixes from outside the team. Its contribution policy also describes maintainer requests and the exception for vouched contributors. Check the target project's current eligibility rules before filing. [T3 Code contribution policy](https://github.com/pingdotgg/t3code/blob/main/CONTRIBUTING.md)

## Screenshots and recordings

The skill marks where an image or recording belongs and lists the file. It uploads nothing. Add the files when you open the PR, or ask your agent to do it.

## Working with other skills and workflows

- `/pr` (Pi prompt template and Claude command) saves a draft description under `dev/PR`. It can follow this skill for the wording.
- `file-pr`, `full-stop`, and `full-send` create live PRs. The skill's description tells agents to load it when those workflows reach the description step.
- `unslop` can clean up the prose afterwards.

## Example

```text
User: Write the PR text for my branch. It fixes the two-account test. CI hit a port collision. I saw 5 duplicates in 20,000 allocations, forced the old test to fail 3/3 times, and ran the fixed file successfully 5/5 times. I didn't check whether another process could take the port before the listener starts.
Agent: Proposes the title "test(desktop): two-account callback test uses two distinct ports", a Problem section with the CI failure and the 5-in-20,000 port reuse rate, a one-line Change, a Scope line saying no issue is needed, and Verification showing 3/3 failures on main and 5/5 passes on the branch, plus a "Not checked" item.
```

## Compatibility

Portable Agent Skills-style instructions. Delivery is verified with Pi 1.6.0 and OMP 19.2.1 on Linux. OMP uses the existing Pi skill manifest without a separate adapter. Other hosts that read `SKILL.md` folders can use the instructions, including Claude Code and Codex. The instructions require no additional package dependencies or executable tools. Reading them proves delivery, not that a model follows the guidance.

## Limits

- The skill cannot verify a claim. If the agent has no evidence, the skill asks it to say so, but you still have to check what it wrote.
- The style fits fix-oriented repos. Projects that want long design write-ups in the PR need their own template.
- The annotated examples were collected in November 2026.
