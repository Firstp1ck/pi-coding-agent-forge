# Development guide: T3 environment setup

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Layout and behavior

`skills/t3-environment-setup/SKILL.md` owns the workflow. `references/platforms.md` supplies platform-specific commands. `scripts/environments.py` loads an allowlisted dotenv data format and writes it atomically. It never executes values or starts SSH. Its `probe` command checks the root page and `/.well-known/t3/environment`; protocol comparison is independent of version-string equality. Redirects are rejected, requests have deadlines and descriptor reads are capped. It uses the standard HTTPS verifier and sends no auth credentials.

`scripts/backup.py` opens source SQLite files read-only. It recognizes the orchestration-v2 run projection conservatively: any nonterminal/unknown status blocks restart readiness. SQLite backup and quick_check have a progress deadline. File preservation is intended for small service configuration and launcher files, not arbitrary trees; an outer process bound is needed for potentially blocking file I/O. A failed backup is retained with an incomplete marker. The ephemeral ownership database is excluded because a running backend holds it locked.

`scripts/serve_route.py` is a pure check of `tailscale serve status --json` output. It merges `TCP`, `Web`, `AllowFunnel` and the nested `Foreground` configurations. Empty input is an error, because a failed remote command must not look like a host without routes. Tailscale Services (`Services`) have their own addresses and are ignored.

The package has no npm dependencies or lifecycle hooks. Its explicit publication allowlist includes the example registry, instructions and helpers; it excludes real dotenv files, tests, local backups and bytecode. Personal device metadata is written only to the ignored `.env`. Do not copy that file into a reference, test fixture, package description or published example.

## Local validation

From the package directory, through the host's resource launcher when installed:

```sh
npm test
npm pack --dry-run --json --ignore-scripts
python3 ~/.codex/skills/.system/skill-creator/scripts/quick_validate.py skills/t3-environment-setup
git diff --check
```

Tests use temporary registries, a local HTTP server and real WAL-mode SQLite databases. They check registry round trips and rejection, intentional replacement, protocol comparison, redirect refusal, active-run guards, Serve port decisions, ownership-lock exclusion, backup integrity and deadline failure. Fixtures contain no real host addresses or credentials. Local tests do not install T3/Tailscale, change services or operate on the saved devices.

The independent creation review found one credential-location defect, accepted and fixed. Stateful CLI operations now carry the verified T3 home with `--base-dir`, separately from the helper's `userdata` path. A real CLI check in disposable directories, with a conflicting `T3CODE_HOME`, confirmed that a pairing credential was written only to the explicit home. Its returned secret was neither printed nor retained; the disposable directories were removed. The review reported no other demonstrated defects.

Use `environments.py list/show` against the ignored local registry, then `probe <name> --client-url <local-client>` for a read-only live check when authorized. A successful probe does not establish provider inference or saved desktop pairing. Windows command recipes and deployment must remain labeled untested until exercised on Windows; Linux tests do not prove Windows ACLs or Task Scheduler behavior. This creation run validates the helpers on Linux and retains the prior real Linux/Sailfish setup as workflow provenance, not as a fresh cross-platform execution claim.

For local discovery, link `skills/t3-environment-setup` into the harness's skills directory without replacing existing entries. By default the helper reads and writes the user configuration directory (or `T3_ENVIRONMENTS_FILE` / `--env-file`); if the default file is missing while a legacy package-root `.env` exists, the missing-file error points to that legacy file with `--env-file` and migration instructions. Start a new harness session for catalog refresh. Installation/publishing is separate from source creation; this package is not published by this task.
