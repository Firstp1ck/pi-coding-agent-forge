# Development guide: Hyprland Quickshell App

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package structure

- [SKILL.md](skills/hyprland-quickshell-app/SKILL.md) holds the stages, model roles and approval points.
- [companion-handoffs.md](skills/hyprland-quickshell-app/references/companion-handoffs.md) defines the plan file, what each companion skill receives and must return, and the version checks.
- [live-testing.md](skills/hyprland-quickshell-app/references/live-testing.md) orders the test environments, sets the restore gate for real user state and says what static checks do not prove.
- [council.md](skills/hyprland-quickshell-app/references/council.md) is the fallback council procedure. It is adapted from the MIT-licensed council skill in [tstack](https://github.com/t3dotgg/tstack) and keeps that notice.

The skill coordinates its companions. Rules for styling, GUI testing, profiling or README writing belong in the companion packages.

## Why this is a separate package

`pi-skill-desktop-visual-design` was the closest existing home. Adding the skill there would have given everyone who only styles a component four more skills.

## Dependencies

Pi does not load skills from ordinary npm dependencies. Each companion therefore appears in three places in `package.json`: `dependencies`, `bundledDependencies` and a `node_modules/...` path under `pi.skills`. The published archive contains the companions, so users get the versions that were installed when the package was packed.

After a companion release, raise its range here, refresh the lockfile, bump this package and check that the handoffs still match the companion's instructions. No npm package provides `council`, so that procedure lives in this package.

## Set up a checkout

`node_modules` is not tracked. Install the companions locally before testing, linking or packing:

```bash
npm install --ignore-scripts
```

## Link into OMP

Run from this package directory after setting up the checkout:

```bash
omp plugin link "$PWD"
omp read skill://hyprland-quickshell-app
```

OMP 19.2.1 discovers only the package's own `skills/` directory. To use a companion on its own in OMP, link its package separately.

## Validation

Run from the package directory:

```bash
npm test
node ../dev/scripts/validate-skill-routing-fixtures.mjs --fixtures tests/routing --skill-root skills
npm pack --dry-run
```

`npm test` checks that every manifest path resolves to a valid skill, that all dependencies are bundled and that links resolve. The [routing examples](tests/routing/hyprland-quickshell-app.json) separate a whole app from styling one component or looking up documentation.

These checks show that the skill is delivered. They do not show how an agent behaves with it. After a material change, try the skill in a fresh session with a request such as "Build a keybind overlay in my current design" and check that the agent:

- asks for design examples and about the council in one round, before it writes files;
- runs no council after "no council" and does not ask again;
- waits for plan approval, and asks separately about `TECHNICAL.md`, `DEVELOPMENT.md` and performance tuning;
- resumes from the plan file in a new session without repeating answered questions;
- asks before it opens a window on the live desktop, and changes no real setting without a confirmed way to restore it or the user's explicit acceptance.
