Plan an npm release and verify package contents, dependency order and registry status.

Identify the registry, exact package names, intended versions and tags. Read release instructions and lifecycle hooks before running commands. Check the working tree and compare the actual npm pack archive in an isolated build against the previous release. Inspect file lists, secrets, licenses, entry points and required dependency versions. Verify a clean local tarball install and run affected tests.

Report blockers and order dependencies before consumers. A release plan alone never authorizes publishing. Require explicit authorization for the exact candidates and follow the repository release process. After an upload, verify the version and integrity in the registry. Treat ambiguous responses as unverified and check before any retry.

If the repository prepares a GitHub release, review the batch and changelog against verified public uploads. Keep logs private. Get approval before pushing a commit that publishes the release. If that step fails, retry the GitHub release separately from npm.
