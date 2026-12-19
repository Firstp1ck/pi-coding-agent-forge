# Private Forge analytics

The [workflow](../../.github/workflows/analytics.yml) saves one JSON file per UTC day in a separate private GitHub repository. Open `snapshots/YYYY-MM-DD.json` on its default branch to see the results. Anyone who can read that repository can see the entire history, including referring sites and popular paths.

## Set up the archive

1. Create a dedicated **private** repository and initialize its default branch with a README. Limit access to people who need the data. Keep Pages, forwarding integrations and other workflows off there. Never change the archive to public. The collector checks visibility before each write, but that cannot protect files you publish later.
2. In the source repository, create an Actions environment named `analytics`. Restrict it to the default branch and protect changes to that branch, especially the workflow and collector. The job [uses the environment without creating a deployment](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#example-using-an-environment-without-creating-a-deployment). Leave custom deployment protection rules off. Required reviewers will pause scheduled runs.
3. Add the three environment secrets below. Use two different fine-grained personal access tokens with expiration dates. Select only the indicated repository for each. GitHub includes read access to repository metadata.
4. Under **Actions → Private Forge analytics**, run the workflow on the default branch. Verify the file in the private repository. Then set the source **repository variable** `ANALYTICS_ENABLED` to `true` for daily runs at 10:37 UTC. Clear the variable to pause the schedule. Manual runs remain available.

| Environment secret | Value or access |
| --- | --- |
| `ANALYTICS_REPOSITORY` | Archive name in `owner/repository` form |
| `ANALYTICS_READ_TOKEN` | Source only, Administration read, from an account with access to [repository traffic](https://docs.github.com/en/rest/metrics/traffic) |
| `ANALYTICS_WRITE_TOKEN` | Archive only, [Contents read and write](https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents), with permission to commit to its default branch |

Only the collector step receives these secrets. It keeps records in memory, sends no credentials to npm and uploads no artifacts. Public logs give the failing stage without request URLs, responses or records. Keep debugging off and rotate tokens before expiry. To retire the workflow, disable it and revoke both tokens.

## Read a snapshot

The file date is the UTC collection date. Each entry under `records` includes the start time of the run that collected it in `observedAt`. Successful entries have `status` set to `ok` and a `value`.

- `views` and `clones` include counts and uniques for GitHub's rolling 14 days and the daily figures GitHub returned. For unique visitors across the window, use `views.value.uniques`. Adding daily uniques counts repeat visitors more than once.
- `referrers` and `paths` cover GitHub's top ten over the same window. `repository` holds the current star and fork counts.
- `npm:<name>` contains daily [npm downloads](https://github.com/npm/registry/blob/main/docs/download-counts.md) for the last seven available days. Use the reported dates to avoid double counting overlapping windows. The collector reads names from top-level package manifests and skips private packages.
- `search:<query>` gives the one-based position in the first 100 [GitHub repository results](https://docs.github.com/en/rest/search/search#search-repositories) in default best-match order. A null position means the repository was absent from the results checked. Incomplete searches count as errors. Edit `searches` in [collect.mjs](collect.mjs) to change the queries. Results reflect the reader token's access and can differ from browser results.

## Recover from a failed run

Check the private file for entries with `status` set to `error` and a short `reason`. The job fails after saving the other results. npm can return 404 for an unpublished package or missing statistics. The collector records `unavailable` and leaves the count unknown. If all packages return 404 the job also fails.

Retry on the same UTC day to fill gaps. Successful observations stay unchanged. Retired packages and queries stay in the file but no longer affect the run result. A retry writes only if the file changes and requires the previous file's blob SHA for updates. If the write failed or its confirmation was lost, the next run reads the file again. After midnight a new file starts. Missed search positions and point-in-time counts cannot be reconstructed.

If the archive check fails, verify both token scopes and expiry, the repository name and visibility, and branch permissions. The collector refuses redirects, a shared token, the source repository itself and unexpected archive files. It checks the destination identity and visibility again just before writing. Each request has an eight-second timeout. For up to 200 packages the collector spaces public npm requests 3.2 seconds apart. It allows three rate-limit retries in total and stops starting requests after 8½ minutes. The job stops after 12 minutes.

## Test offline

Run from the repository root with the Node version in [the repository pin](../../.node-version). The tests use temporary manifests and simulated HTTP responses, including a visibility change, a conflicting update and a lost write response. They need no credentials or installed dependencies.

```sh
node --test dev/analytics/*.test.mjs
```
