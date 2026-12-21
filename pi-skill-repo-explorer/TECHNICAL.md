# Technical reference: Repo Explorer

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

A Pi and OMP skill for use before modifying unfamiliar codebases, answering where/how something is implemented, tracing dependencies, mapping repo structure, or planning changes. Explores a repository and returns a strict JSON handoff with key files, symbols, risks, and evidence.

## Install

```bash
pi install npm:@firstpick/pi-skill-repo-explorer
```

## OMP local setup and compatibility

OMP 19.2.1 on Linux can use the existing skill and native exploration tool through the package link:

```bash
omp plugin link /path/to/pi-skill-repo-explorer
omp read skill://repo-explorer
```

This is a user-level link, including when OMP is given `--scope project`. Keep the checkout at the linked location. Start a fresh OMP session after linking or updating; the same link is available when you start a session in another project. No npm publication or global install is needed for this local setup.

Python 3 must be available as `python3`, `python`, or `py` on PATH. The installed skill directory must be writable for effectiveness reports. Linux delivery and fixture execution are verified with OMP 19.2.1 and Pi 1.6.0. Other platforms and versions are unverified. Instruction delivery and deterministic fixture execution do not establish model compliance or exploration accuracy for every repository.

## Configuration

No required configuration.

## Native-first usage

`repo_explorer_explore` is the routine exploration path. Agents call it directly with the compact defaults. In hosts without this tool, the skill runs the bundled Python scripts and keeps the index in a private temporary directory.

Files are ranked by the words in your question. Use names the code is likely to contain, and expect tests and documents among the results. The agent opens the files to confirm where the behavior is implemented. If the result reports a gap, a narrower call or an exact search fills it.

## Storage

Index/cache state is stored under `~/.pi/agent/state/repo-explorer`. Every native exploration also writes an effectiveness report in the installed `skills/repo-explorer/` directory. Reports are not removed automatically, so the directory grows with use. Old effectiveness reports can be deleted when they are no longer needed; the next exploration recreates current tracking output.

## Privacy and troubleshooting

The tool indexes a readable local target and creates local cache and report files. OMP retains the same Pi state location described above; the plugin link does not migrate storage. Treat indexes and reports as private repository material, even though the tool redacts recognized secret patterns. Review them before sharing.

If the skill is missing, check that the linked checkout still exists, run `omp read skill://repo-explorer`, then start a fresh session. A readable skill alone does not prove the native tool loaded. Check startup errors if `repo_explorer_explore` is absent. For Python errors, make Python 3 available on PATH. For report-write errors, check write permissions on the installed skill directory. Narrow the target or request more evidence when the validated handoff reports an explicit gap.

## Tools

- `repo_explorer_explore`: the routine native path to build/refresh a local repo index, extract a budget-aware goal-focused handoff, validate it, write an effectiveness report with omitted counts, improvement signals, downstream feedback placeholders, and limitations, then return compact model-visible results. Defaults to `budget: "compact"` and no evidence snippets.

## Example view

```text
User: Map how authentication works in this repository. Return the key files, symbols, dependencies, risks, and evidence without broad shell exploration.
Agent: Calls `repo_explorer_explore`, opens the key files and explains where sign-in happens, with file and line references.
```
