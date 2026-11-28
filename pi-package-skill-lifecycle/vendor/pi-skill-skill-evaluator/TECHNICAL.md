# Skill Evaluator technical reference

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Requirements and hosts

Use Python 3.10 or newer on PATH. Tools try `python3`, `python`, then `py`. Bundled CLIs require Bash, `readlink -f`, and `python3`. Linux with Pi 1.6.0 and OMP 19.2.1 is the verified scope; other platforms are unverified.

Both hosts expose `skill_eval_run` and `skill_eval_all`. Link a local vendor directory with `omp plugin link /absolute/package/directory`, retain it, and restart OMP. The link is user-wide across projects. Pi continues to install through the lifecycle parent package.

## Commands

```text
skill_eval_run SKILL_PATH [OPTIONS]
skill_eval_all [DISCOVERY_OPTIONS] [OPTIONS]
```

`SKILL_PATH` accepts a directory or Markdown file, including a leading `@`. Relative CLI paths resolve from the shell directory. Tools resolve paths and default project discovery from the caller's current project.

| Shared option | Meaning |
| --- | --- |
| `--format json\|markdown` | Standard output format; default `markdown`. |
| `--json-output PATH` | Also save JSON; the parent directory must exist. |
| `--markdown-output PATH` | Also save Markdown; the parent directory must exist. |
| `--skip-tests` | Never import or run target tests. |
| `--test-timeout SECONDS` | Timeout for each test runner; default 60 seconds. |

| Discovery option | Meaning |
| --- | --- |
| `--cwd PATH` | Project directory for discovery; default current directory. |
| `--agent-dir PATH` | Select a Pi agent directory explicitly. |
| `--skill-root PATH` | Add a root; repeat for multiple roots. |
| `--enabled-only` | Apply Pi settings enable/disable filters. |
| `--no-settings` | Ignore Pi settings; retain default and explicit roots. |

The matching tools use the same names. Ask the agent to set `skipTests: true` before auditing untrusted content. Reports are returned directly and can also be saved. The tools bound the entire evaluation at three minutes, even if a bank contains many individually bounded tests. A killed or cancelled process may leave no complete report.

## Discovery and isolation

The agent directory defaults to `PI_CODING_AGENT_DIR`, otherwise `~/.pi/agent`. Discovery includes its `skills` directory, `~/.agents/skills`, project and ancestor `.pi/skills` and `.agents/skills`, explicit roots, and locally resolvable Pi package sources from `settings.json`.

Enabled-only means Pi settings filters, not OMP's active-skill selection. Native OMP configuration and plugin inventory are not enumerated. Under OMP, pass the intended Pi bank directory explicitly if it differs from the host agent directory. Changing `PI_CODING_AGENT_DIR` also redirects OMP configuration and sessions; it is not an evaluator-only setting. No content is migrated.

For a controlled audit, use a separate HOME, an empty explicit agent directory, a clean project directory, `--no-settings`, and explicit roots. Without the separate environment, `--no-settings` alone does not exclude default roots.

## Reports and exit status

Exit `0` means no blocking findings, including reports with warnings. Exit `1` means blocking evaluation findings. Invalid arguments, unavailable Python, I/O errors, timeouts and cancellation are operational failures, not completed evaluations.

The evaluator writes only requested report files, overwriting existing destinations. Reports may contain local paths, instructions, and test output; store and share them accordingly. It creates no private skill bank and does not enable skills or publish packages.

## Safety and troubleshooting

Target tests execute arbitrary code with your current permissions. Timeout and cancellation are execution bounds, not security isolation. Use `--skip-tests` for untrusted targets. Target tests may change files or access the network.

In the verified Pi 1.6.0 host, cancellation terminates the evaluator but can leave a child test running and writing files afterward. This limitation also occurs with the original evaluator. OMP 19.2.1 stopped the selected synthetic child test without a late write. Neither result establishes containment of arbitrary descendant processes.

If Python is unavailable, install it through your normal platform setup and restart the host. For output errors, create destination directories and check permissions. For missing skills, verify the explicit agent directory, root paths, and Pi settings filters. Unresolved remote package sources can make discovery incomplete.

See the bundled [test conventions](skills/skill-evaluator/references/TEST-CONVENTIONS.md) for target fixtures and [DEVELOPMENT.md](DEVELOPMENT.md) for contributor checks.
