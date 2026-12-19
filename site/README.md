# Forge documentation site

Build a static catalog of Pi packages and portable workflows from a Git checkout. Use the Node version in [the project pin](../.node-version). The site has no npm install step.

## Build and check

From the repository root, run

```sh
node --test site/*.test.mjs
node site/build.mjs
```

The build prints the path of a fresh temporary directory. Open its `index.html` locally. Search for `/webui-start`, open Pi Web UI and return with Back. Combine an agent and type filter, search for a nonexistent name and clear the filters. Check the mobile view and keyboard focus. Copy a command on a secure origin and confirm that blocked clipboard access leaves it selected for manual copying.

## Rank by npm downloads

The default local build works offline. Run `node site/build.mjs --with-downloads` to build the same ranking as Pages. Only the build contacts the [public npm downloads API](https://github.com/npm/registry/blob/main/docs/download-counts.md). It requests up to four packages at once with an eight-second timeout per request. No credentials or private traffic data are needed.

The catalog lists the highest seven-day download totals first, with ties in npm name order. Downloads can include automated installs and repeat downloads. The library `@firstpick/pi-utils` is excluded. Filters preserve the order. A text search prioritizes relevance and uses downloads to break ties.

If npm returns different weeks, the build uses the week covering the most packages, preferring the latest in a tie. The page shows the exact dates and flags partial coverage. Missing or invalid totals appear last as unavailable. If no counts are available, the page keeps the usual catalog order until the next build.

## Content

- The maintained [root catalog](../README.md#find-what-you-need) supplies titles, summaries and destinations. The in-development GUI Testing scaffold, deprecated skills and internal utilities stay out of install results.
- Public package manifests and README files supply the searchable text, features, setup reminders and Pi commands. Commands describe the documented setup, without a live registry check. Review new publication caveats before exposing copy controls.
- The [OMP declaration table](../omp.md#package-declarations) supplies local compatibility evidence. The later acceptance records for Qt WebUI and Skill Lifecycle supersede their original rows. Merged skills awaiting fresh OMP verification stay out of this filter. Consult the linked package guides for current version and setup limits.
- The [portable catalog](../agent-skills/catalog.mjs) supplies individual workflows for Codex, Claude Code and Antigravity. A portable workflow does not add native tools. If the build flags a changed adapter, follow the [adapter review process](../agent-skills/DEVELOPMENT.md).
- Update [the guides](guides.mjs) alongside command changes. The generator copies only the selected screenshot and site assets into the fresh output directory. Search runs in the browser. The URL fragment holds the query and filters, so shared links can contain search terms.

## Publish and verify

Select **GitHub Actions** in the repository's Pages settings and allow deployments from `main` in the `github-pages` environment. The [Pages workflow](../.github/workflows/pages.yml) runs daily at 12:23 UTC, on pushes to `main` and on manual dispatch from that branch. Only the deployment job can publish. A failed build leaves the last deployment in place. To roll back, revert the affected site change through the normal review process and publish that revision.

The canonical URL is `https://firstp1ck.github.io/pi-coding-agent-forge/`. For Google Search Console, add a URL-prefix property for that URL. Put only the public HTML tag's `content` value in the Actions repository variable `GOOGLE_SITE_VERIFICATION`. Deploy, verify the property and submit `sitemap.xml`. The site does not include traffic data, cookies or analytics scripts.
