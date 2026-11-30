# Technical reference: Shoo Auth

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

A Pi skill for evaluating, implementing, reviewing, and debugging Shoo auth (`shoo.dev`) Google sign-in in browser apps.

## Compatibility and installation

This instruction-only package works with Pi and Oh My Pi. Local delivery and discovery were checked on Linux with Pi 1.6.0 and OMP 19.2.1. Other platforms and host versions have not been verified. No runtime dependencies or auth integration are installed by this package.

Review the draft before making it discoverable. For Pi:

```bash
pi install npm:@firstpick/pi-skill-shoo-auth
```

For OMP, use a retained local checkout:

```bash
omp plugin link /path/to/pi-skill-shoo-auth
omp read skill://shoo-auth
omp read skill://shoo-auth/references/shoo-docs-summary.md
```

The two read commands display the complete skill and bundled reference. Linking is user-level and works across projects. OMP 19.2.1 keeps that scope even with `--scope project`, so do not use that option to seek project isolation. Keep the linked directory at the same path and start a fresh session after linking or updating it.

## Configuration

No package-specific host settings are required. Share the frontend framework, application origins, callback path, server verification runtime, and redacted errors when asking for help.

Shoo implementation tasks may require project-specific app origins, callback paths, and a server runtime that can verify signed identity tokens. Those are application choices; linking this skill does not configure them.

## Storage and privacy

The package has no credential store or background service. Pi manages the installation in its agent configuration. OMP stores the package link under `~/.omp/plugins/node_modules/@firstpick/pi-skill-shoo-auth` in its default configuration. The host controls chat history and sessions separately.

Reading the instructions does not contact Shoo or Google. Following the sign-in workflow does contact both services and changes browser storage. Obtain approval before operational sign-in tests. Never share or commit raw identity tokens, private keys, or callback URLs containing codes or state. Production authorization requires server-verified identity; browser-local identity and decoded claims are insufficient.

## Limits and updates

The skill and its reference are a draft snapshot. Review current Shoo documentation and adoption risk before a production or security-sensitive decision. Installing the package makes the draft discoverable even though the preserved skill text describes its original disabled draft location. Installation or linking therefore requires your prior review.

Instruction delivery proves that the host can read the guidance. It does not prove model compliance, working authentication, or production security. Review proposed code and run application-specific checks before deployment.

Update the retained checkout, review changes, then start a fresh session. To roll back, restore a previously reviewed package version or checkout revision and restart the host. This package performs no data migration.

## Troubleshooting

If OMP cannot resolve `skill://shoo-auth`, check that the retained directory exists, repeat the link command with its absolute path, and start a fresh session. Confirm the reference read command works too. If Pi does not list the skill, confirm the local or npm installation and restart Pi.

For callback, audience, or session failures, share redacted application details and ask for a review using `shoo-auth`. Do not paste a live token to demonstrate the failure.
