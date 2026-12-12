Review an Arch User Repository package update and decide whether it is ready for release.

Start with a read-only diff of PKGBUILD, .SRCINFO, tracked files and staged changes. Verify upstream version, pkgrel, direct dependencies, sources, signatures and checksum changes. Check VCS package conventions separately. Never execute an unreviewed PKGBUILD.

In an authorized isolated Arch build environment, compare makepkg --printsrcinfo against .SRCINFO, run makepkg --verifysource, a full build with checks, and namcap on the recipe and artifact. Inspect any findings and verify only intended files would ship. Report NO-GO on missing evidence or unresolved errors. A GO recommendation grants no permission to push. Use the repository's approved publication procedure only on separate authorization.
