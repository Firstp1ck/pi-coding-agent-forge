# Skill Creator technical reference

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Requirements and compatibility

The extension is verified with Pi 1.6.0 and native OMP 19.2.1 on Linux. Standalone commands require Node.js; generated tests require Python 3. No model service is needed to run a standalone draft command. A tool invocation uses your host's configured model provider.

Pi and OMP expose the same three tools: `skill_create_draft`, `skill_create_from_notes`, and `skill_create_from_patch`. There are no package slash commands. The bundled `skill-creator` skill includes its authoring, quality, portability, and drafting references.

The configured Pi/Agent Skills workflow and bank remain the target from either host. OMP support does not migrate existing drafts or inventory every native skill bank. Native host discovery protection supplements the existing Pi guard.

## Draft storage and discovery

Standalone drafts default to `~/.pi/agent/drafts/skills/<name>/`. `PI_CODING_AGENT_DIR` replaces `~/.pi/agent`; a relative override resolves from the process working directory. Leading `~` and `@` source-path notation are supported. Relative output and source paths resolve from the current project directory.

With package-skeleton output, the default destination is `./pi-skill-<name>/`. The skill is inside that package's `skills/<name>/` directory. Creating the package does not install it.

The guard checks standalone and package-skeleton destinations and resolves existing symlinks, including dangling output-file and skill-directory links. It protects the configured agent skill directory, conventional OMP and Agent Skills directories, and project ancestor skill directories. In OMP tools it additionally protects the active profile's skill and managed-skill directories, configured custom directories, GitHub and OpenCode project skill directories, host configuration skill directories, and roots associated with loaded skills/plugins. Empty custom-directory entries are ignored; a leading `@` in a configured directory remains part of its name. This is conservative: a root remains protected even when discovery is currently disabled.

The standalone Node commands cannot consult OMP's in-process profile or custom-directory settings. They guard conventional directories and the explicit agent-directory override. Choose an output outside any additional directories you have configured for discovery. An unlinked or inactive plugin with a custom resource layout is not a complete native bank inventory.

Ordinary directory aliases remain supported when the final draft destination is outside the protected roots, including when the output file does not exist yet. The existing overwrite and explicit approval requirements still apply.

The existing explicit approval controls are `allowDiscoveredOutput` for tools and `--allow-discovered-output` for commands. They permit writing into discovered directories and therefore may make the draft available immediately. Use them only after an explicit review and approval decision. There is no automatic settings edit, link, install, or enable step.

Under OMP, `PI_CODING_AGENT_DIR` also redirects host configuration, models, and sessions. It is not a draft-only setting. OMP profiles can establish that override themselves. No content moves when changing hosts or profiles; check the resolved output path returned by the tool.

## Project verification recipes

Ask the `skill-creator` skill to create a reusable verification skill for a project. This is an authoring mode, not a new tool or command option. The agent inspects the application's launch commands and test harness, records important journeys and expected outcomes, and writes a disabled draft with evidence and cleanup instructions.

The recipe references existing repository tests and scripts. It must be exercised through at least one complete journey before it is reported as verified. Other journeys and unavailable platforms remain explicitly unverified. If execution is blocked, the output stays an incomplete draft. Creation does not install the recipe, change discovery settings, or authorize production writes.

## Commands

From the installed `skill-creator` skill directory, use Node explicitly:

```bash
node ./scripts/skill_create_draft.mjs \
  --name package-cleanup \
  --source-notes ./examples/example-successful-trajectory.md \
  --reusability repeated-3-plus \
  --reuse-count 3 \
  --reusability-evidence "Three successful reviewed package cleanup runs." \
  --with-tests --json
```

`skill_create_from_notes.mjs` and `skill_create_from_patch.mjs` use the same options. Supply `--source-notes` or `--source-patch` respectively. The generic draft command accepts either source or `--source-text`. If inline source is nonempty it takes precedence; otherwise a notes path takes precedence over a patch path.

| Option | Effect |
| --- | --- |
| `--name <name>` | Required; normalize to lowercase hyphenated skill name, at most 64 characters. |
| `--reusability <class>` | Required: `repeated-3-plus`, `expensive`, `strategic-reuse`, or `confirmed`. `unknown` blocks creation. |
| `--reusability-evidence <text>` | Required concrete explanation, at least 12 characters. |
| `--reuse-count <count>` | Optional observed uses; a supplied positive count below three blocks `repeated-3-plus`. |
| `--source-notes <file>` / `--source-patch <file>` / `--source-path <file>` | Read a source artifact; no source is executed. |
| `--source-text <text>` | Use inline source. |
| `--output <dir>` | Choose the draft directory, or package root with `--package-skeleton`. |
| `--package-skeleton` | Also create a package manifest, README, and MIT license. Review these before distribution. |
| `--description <text>` | Supply the routing description. |
| `--invocation <model\|user>` | Choose model routing or manual invocation; default `model`. Manual drafts suppress model invocation after installation. |
| `--leading-word <word>` / `--branch <trigger>` | Repeat to supply vocabulary and trigger branches. |
| `--should-trigger <example>` / `--should-not-trigger <example>` | Repeat to supply positive and negative routing examples. |
| `--disclose-reference` | Save sanitized source as a separate reference; long source also triggers this automatically. |
| `--quality-pass` | Record a requested quality pass; it is not independent quality approval. |
| `--with-tests` | Add a generated structural contract test and sanitized source fixture. |
| `--run-evaluator` | Try an installed `skill_eval_run` command; absence is reported. |
| `--local-only` | Mark intentional Pi-local assumptions; review before sharing. |
| `--overwrite` | Permit replacing existing generated files. Default refuses an existing file. |
| `--allow-discovered-output` | Explicit approval override described above. |
| `--json` | Print the structured draft report. |
| `--help` | Print command help without creating a draft. |

Example package skeleton:

```bash
node ./scripts/skill_create_draft.mjs \
  --name package-cleanup --source-notes ./cleanup-notes.md \
  --reusability strategic-reuse \
  --reusability-evidence "Expected to recur across package maintenance work." \
  --package-skeleton --output ./review/package-cleanup --with-tests
```

## Safety and limitations

Reusability evidence is a required input, not an independent verification of success. Generated tests check structural properties and private-looking paths; they do not establish workflow quality or model obedience. Review routing examples and compare the procedure with successful source evidence.

Source artifacts, references, and fixtures stay on disk in your selected destination. Tool arguments/results can be retained in host sessions or sent to your configured provider. Do not include secrets, tokens, credentials, or private customer data. Sanitization covers the current home path and common `/home/<name>` and `/Users/<name>` prefixes only.

The generated body is a scaffold: source lines become steps and the remaining sections are general text. The bundled skill tells the agent to replace them. The generated contract test checks only for the scaffold's headings, so replace it when you rewrite the body.

The draft command does not execute the source notes. `--run-evaluator` invokes an external command if installed. Review that evaluator's execution policy before use. It is optional; a missing evaluator is reported as unavailable rather than blocking draft generation.

Output consists of multiple files, not a transaction. A later write failure can leave an earlier file created. Refusal never authorizes cleanup or overwrite; inspect the reported destination before retrying. Output checks do not provide an adversarial filesystem sandbox against another process changing symlinks during a write.

## Review, update, and troubleshooting

Keep a backup before using overwrite or updating a draft. Installing a package update does not move, remove, or enable earlier drafts. To make a reviewed draft available, explicitly install its package or copy it into a configured skill root, then reload or restart the host. A missing draft in the active skill list is expected before that step.

If creation is blocked, supply concrete reuse evidence or record a note instead. If the tool refuses a discovered root, choose an ordinary review directory. If it refuses overwrite, inspect the existing files and select a new directory unless replacement was explicitly approved.

If a source file cannot be found, check the current directory and any leading `@` or `~`. If a bundled command is run from an OMP skill link, use `node` explicitly: the OMP executable is not a Node interpreter. If evaluation is unavailable, inspect built-in validation and arrange a separate review. See [DEVELOPMENT.md](DEVELOPMENT.md) for implementation and test details.
