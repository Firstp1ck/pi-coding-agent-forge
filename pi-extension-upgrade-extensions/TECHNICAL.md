# Technical reference: Upgrade Extensions

Advanced user setup, configuration, compatibility, security and troubleshooting information.

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Requirements and installation

Use the installation command for your host in the [README](README.md#install). OMP support targets 19.2.1 and uses its native plugin manager and interactive dialogs. Pi retains its existing extension entry. Linux is verified; other operating systems are unverified.

Both hosts need npm, registry access and write access to their package installation. Put `pi` or `omp` on PATH, matching the host and profile you are running. The extension inherits your environment, including registry authentication and host profile settings. It has no additional configuration file.

This version requires `@firstpick/pi-utils ^0.3.3`. That version was available locally during verification but was not published. Fresh registry installation and dependent publication must wait for it.

## Commands and selection

| Command | Behavior |
| --- | --- |
| `/extensions-update` | Check supported npm packages and choose updates interactively |
| `/extensions-update all` | Check supported npm packages and upgrade every candidate without a picker |

Pi selection controls:

| Key | Action |
| --- | --- |
| Space | Toggle the current package |
| `a` | Select all or clear all |
| Enter | Start selected updates |
| Escape | Cancel |
| Arrows or `j`/`k` | Move through the list |

OMP selection controls:

| Key | Action |
| --- | --- |
| Enter | Toggle the current plugin |
| Ctrl+S | Start selected updates |
| Ctrl+A / Ctrl+X | Select all / clear all |
| Escape / Ctrl+C | Cancel |
| Arrow keys | Move through the list |
| Typing | Search plugins |

OMP starts with nothing selected. Saving an empty selection performs no upgrades. Search limits bulk actions to visible matches. Interactive selection requires OMP's terminal interface. In noninteractive OMP sessions, only explicit `all` can start upgrades. A reload prompt appears only in interactive OMP after a successful operation.

## Host-specific behavior

Pi reads string-form `npm:<package>` entries from its agent settings, normally `~/.pi/agent/settings.json`. `PI_CODING_AGENT_DIR` redirects this location. Versioned and scoped npm entries keep their package identity, but selected updates install `latest`. Pi's existing check relies on its install preview output; it does not perform OMP's installed-version comparison. Object-form Pi settings entries are unsupported.

OMP enumerates its own installed plugins and compares their installed versions with npm's latest published version. Equal or newer installed versions are left alone. The preview shows installed and available versions. The actual upgrade resolves the latest version again, so a newly published version may differ from the preview. The completion message reports the version returned by OMP.

OMP updates only registry npm sources. Local links and local paths are skipped with a named warning, including a local link that replaced an earlier registry installation. A profile containing only local links has no registry candidates. Git, URL, local archive, npm alias and other unsupported sources are skipped rather than converted to registry installs. Marketplace plugins are outside this command's scope. An npm plugin with the same name as an installed marketplace plugin is also skipped because OMP could select the marketplace plugin instead. Manage that collision through OMP directly. OMP keeps ownership of package storage, settings and enabled features.

Registry lookup failures skip the affected package while other packages remain selectable. Upgrade failures are reported per package and later selections still run. A partial check never claims every plugin is current.

## Safety, cancellation and recovery

Updates use the host's normal installer and may run package scripts. The extension sends package names to npm and the host command on your machine; npm uses your configured registry. It does not send package data to an AI provider or write a separate package inventory.

OMP bounds enumeration and individual npm lookups to 30 seconds and each upgrade to two minutes. Excessive subprocess output, session switches, branch or tree navigation, clearing the session and shutdown stop the operation. A selection from the previous session cannot start later upgrades. These bounds apply to the new OMP path. Pi retains its existing subprocess behavior.

Escape before confirmation performs no upgrades. Once an upgrade starts, cancellation cannot promise rollback of an interrupted installation. Check `omp plugin list` and the affected package before retrying. Completed updates remain installed if a later update fails. Choose No at the reload prompt to keep working, then reload or restart when ready.

## Troubleshooting and limitations

- **No registry-installed npm plugins:** install a registry plugin or manage local and marketplace sources through OMP directly.
- **Unsupported installation source:** use the source's own update method. This updater will not rewrite it.
- **Lookup failure:** check registry availability, authentication and npm on PATH. Retry when the cause is resolved.
- **OMP enumeration or metadata error:** check that `omp` on PATH matches the running installation and profile. No upgrades start when enumeration fails.
- **Upgrade failure:** read the named package and operation in the notification, then inspect it through your host's package manager. Real registry installation was not exercised by the offline verification fixtures.
- **New code is inactive:** choose reload or restart. Installation alone cannot replace code already loaded in the session.

Compatibility with unrelated local customizations is not guaranteed. See the [contributor guide](DEVELOPMENT.md) for verification scope and known Pi baseline limitations.
