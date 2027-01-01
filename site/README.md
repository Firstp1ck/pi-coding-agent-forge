# Forge documentation site

Build a static catalog of Pi packages and portable workflows from a Git checkout. Use the Node version in [the project pin](../.node-version). The site has no npm install step.

## Build and check

From the repository root, run

```sh
node --test site/*.test.mjs
node site/build.mjs
```

The build prints the path of a fresh temporary directory. Open its `index.html` locally. Search for `/webui-start`, open Pi Web UI and return with Back. Combine an agent and type filter, search for a nonexistent name and clear the filters. Check the mobile view and keyboard focus. Copy a command on a secure origin and confirm that blocked clipboard access leaves it selected for manual copying.

Each section previews up to six cards. On phones, each type previews two until you search or pick a type. This needs JavaScript; without it, the phone view also starts with six. The count beside a type or in a search heading includes collapsed cards. Use **Show … more** and **Show fewer** to expand and collapse a section, even with JavaScript disabled. Search includes collapsed cards. With JavaScript enabled, the URL fragment keeps the query, filters and expanded sections for shared links and Back navigation. Changing the query or filters resets the previews.

Search for `git`. Tools with the term in their name come first under their own heading, and whole words rank before parts of words. Scroll down and check that the bar stays in reach on one line without moving the page. Below 1061 pixels, **Filters** opens the type and agent choices there. Search again from far down the page and check that the results start below the bar.

Search for a nonexistent name and try the suggestions. They come from `suggestions` in [the build](build.mjs), and the tests check that a tool is named after each term. Then pick **Plugins** and a coding agent, and check that the message names the filters as the cause.

Open a screenshot or illustrated example from a filtered or expanded section. Check that Escape, the close button and a click outside the preview return focus to the same thumbnail without changing the results. Dragging from inside to outside should leave the preview open. With JavaScript disabled, the thumbnail links directly to the image.

Reload the catalog with `#q=stats`, then clear the search. Open the Pi Web UI screenshot and copy its install command to verify that cards outside the initial results still work.

Copy the installer command from **Install the skills bundle** on the homepage. Follow **Setup and ZIP download** to check the project requirements and find the ZIP.

Select OMP and check that the setup link replaces the Pi command on each card. Open a skill and check that the link and read commands use its actual package directory and skill name.

Choose a portable agent in the catalog filter. Check the setup link, including Grok Build CLI, whose guide URL uses `grok`. A matching Pi package should now link to setup for that agent. Clear the filter to restore the Pi command. Each agent guide numbers the setup steps and folds the commands for sharing with other agents. Its skill directory starts with 15 rows, or 8 on a phone. Filter it by the task of a hidden skill, clear it, show the remaining rows and click the description of a skill in a multi-skill package. Check that the matching agent and skill open together, and that Back returns to the same row. Without JavaScript, the directory shows every skill.

On a tool page with a portable skill, choose agents with the mouse and the arrow keys. Only the chosen agent's commands should show, the address should follow, and Back should leave the page instead of stepping through the agents. An open skill stays open when you change the agent. Add `#portable-grok` to the address of the open page to check that the picker follows. Without JavaScript, use the disclosure headings to reach the same instructions.

Open the Pi Web UI page at 1440×900. The warning and the install command should sit side by side on the first screen. Open a folded note with the mouse and the keyboard, also with JavaScript disabled. On a phone, check that the warning comes directly before the install card and that Tab follows the visual order. On a desktop, compare a short warning with a long one, such as Safety Guard. Neither column should have a large gap. Only the Copy button of the main install command is orange.

Open the skills bundle page at 1440×900. The warning and the orange Copy button of the project command should be on the first screen, with the user command and the ZIP beside it. Narrow the window to a phone and check that each command stays readable without scrolling sideways.

Open a guide and copy a command and a prompt from its steps. The clipboard should hold neither the label nor the explanation. On a desktop, check that **What to try next** follows the install card without a gap.

Choose the Pi Roam plugins button on the homepage. Check that the page lists every plugin with a large screenshot, that a screenshot opens and closes, and that a card opens the plugin's own page.

Choose **Pi Roam** in the navigation, from the homepage and from a package page. Check that it opens the plugin page, and that the path on a plugin's own page leads back there. Open the homepage with `#pi-roam`, an address that older links use. The catalog should show only plugins, also when another filter was active. Without JavaScript, it leads to the plugin section of the full catalog. Search for `worktree`, open a plugin and return with Back to the same search. Open a plugin screenshot with the keyboard and close it with Escape.

Open the Pi Web UI page, and the guide for it. Click the bar, the picture and the caption of the screenshot card. Each opens the larger view, and closing it returns focus to the card. Without JavaScript, the card links to the image. Pages without a screenshot have no dialog.

On the same page, open **Ask for a check or report that it works** in the OMP card, also with JavaScript disabled. Choose each option and check the title and text in the address of the new tab. Don’t send a test issue. Plan Executor or another tool whose current version was checked shows no form.

The build adds a content hash to the stylesheet and script URLs so browsers fetch changed assets after deployment. Block the stylesheet and check that each disclosure still shows only the action available in its current state.

## Rank by npm downloads

The default local build works offline. Run `node site/build.mjs --with-downloads` to build the same ranking as Pages. The build makes one request to the [public npm registry](https://registry.npmjs.org/-/v1/search?text=%40firstpick&size=250) with a 12-second timeout. It matches the first 250 search results to the catalog by exact npm package name. No credentials or private traffic data are needed.

The catalog highlights up to six packages with the most weekly downloads for the selected agent. The remaining packages, extensions and skills appear once each, grouped by type and ordered by downloads, with ties in npm name order. Selecting a type brings all its matches together. A text search lists tools named after the term before tools that only mention it, ranks whole words first in both groups and uses downloads to break ties. The counts on the type filters follow the search and the selected agent.

The date is the UTC time of the registry snapshot. Cards also show the time since publication at that snapshot. A package with no weekly downloads shows **New** instead of 0 if its latest release is at most 30 days old. Only weekly downloads affect the ranking. If a publication date is missing, the card omits it. Downloads can include automated installs and repeat downloads. The library `@firstpick/pi-utils` is excluded.

The page flags partial coverage. Missing or invalid totals appear last as unavailable. If no counts are available, the page keeps the usual catalog order until the next build. Check the build log for the coverage or failure reason.

## Pi Roam plugins

The catalog lists each plugin with the type **Plugin** and the host **Pi Roam**, so it counts, filters and turns up in search like everything else. Its card leads to a page of its own under `packages/`, with a screenshot, features, warnings and setup. The plugins install into another host, so neither shows `pi install`.

The **Pi Roam plugins** group in the [root README](../README.md#pi-roam-plugins) supplies the set, titles and summaries. The [card list](roam.mjs) adds the order, an icon and a screenshot. When you add, rename or remove a plugin, change both. The build stops if they differ, or if a package manifest does not match. Development snapshots are not listed.

A plugin's page takes its features from **What you can do** in the plugin's README and its warning from **Before you start**. If the README lacks one of these sections, add `features` or a `note` to the card list. The build stops if both are missing.

A card and its page show `pi-roam plugin install npm:<package>` only when the registry snapshot from `--with-downloads` contains that exact package with a stable version. The plugin then joins the npm ranking. Until then it doesn't count as missing download data. Download counts and the version in `package.json` play no part. After a release, run the Pages workflow or wait for its daily build. No site edit is needed.

In every other case, the page shows the source instructions and says that no npm release is confirmed. This includes the offline build, a failed lookup and a package that the registry search does not list yet. A published plugin can therefore fall back to the source instructions for one build. To see both states locally, compare `node site/build.mjs` with `node site/build.mjs --with-downloads`.

Look at a screenshot at full size before adding it to the card list. Leave it out if it shows a host name, a private path or an account.

## Content

- The maintained [root catalog](../README.md#find-what-you-need) supplies titles, summaries and destinations. The in-development GUI Testing scaffold, deprecated skills and internal utilities stay out of install results.
- Public package manifests and README files supply the searchable text, features, setup reminders and Pi commands. Commands describe the documented setup, without a live registry check. Review new publication caveats before exposing copy controls.
- The [OMP declaration table](../omp.md#package-declarations) supplies local compatibility evidence. The later acceptance records for Qt WebUI and Skill Lifecycle supersede their original rows. Merged skills awaiting fresh OMP verification stay out of this filter. A tool page says **checked** only if its version equals the recorded one. For any other version, and for a skill without a record, visitors can open a prefilled GitHub issue to ask for a check or report that the version works. An issue changes nothing on the site. After you have confirmed a check, update the record. Consult the linked package guides for current version and setup limits.
- The [portable catalog](../agent-skills/catalog.mjs) supplies individual workflows for the agents in the compatibility guide. A portable workflow does not add native tools. If the build flags a changed adapter, follow the [adapter review process](../agent-skills/DEVELOPMENT.md).
- A tool page shows the notes from **Before you start**, **Keep in mind** or **Keep it private** in the package README beside the install command. The [note headings](notes.mjs) name the key notes that stay visible, give every other note a short heading it folds under, and move hints about the style, scope or quality of the result to **Good to know**. Anything about files, commands, permissions, network, credentials, cost, private data, deletion or outside services stays in the warning, and so does any note you are unsure about. The file never repeats the note text. Each entry holds a fingerprint of the notes it was written for. After a README change, or when a heading is blank, the page shows all notes open in the warning and the site test names the tool and its new fingerprint. The test also names tools with several notes but no entry, and entries without a tool. Read the notes again before you update the entry. A tool without an entry shows everything in the warning.
- The [related tools](related.mjs) at the end of a tool page are picked by hand, two or three per tool with a short reason. Pick tools that are used together, that do the next step of the same task, or that are an alternative. Read both READMEs, and don’t claim an integration that they don’t describe. When you add, rename or remove a tool, check its picks. The site test names tools without picks and unknown, repeated or self-referring ones.
- Keep [agent setup and starter skills](agents.mjs) in sync with the bundle’s installation guide. The first five appear on the homepage. Verify each starter in an isolated project before listing it. Record client discovery only after the client lists the skill, and report workflow execution separately. Add a [sample request](portable-examples.mjs) for each new public skill. If a skill expects positional arguments, supply those separately and use the example to explain their effect. Check for built-in commands with the same name. Where Claude Code reserves `/ship`, the guide points to `release-new` for draft notes.
- The [artwork helper](artwork.mjs) copies tracked PNGs from each package’s own images directory when the manifest points there through unpkg. Pi Web UI reuses the compact preview. Qt WebUI, BTW and Guided Git use tracked screenshots listed in the helper. Explainer Video shows frames from its Stockroom sample.
- For packages without a screenshot, add a short command or request and an expected outcome from the package docs to [the example list](examples.mjs). The [illustrator](illustrations.mjs) generates a standalone SVG during the build. Its `#icon` view shows the diagram on the card, and the popup opens the whole image. Keep the text short enough for two lines per field and check the enlarged image on mobile. Remove the example when adding a screenshot. All artwork loads locally.
- Update [the guides](guides.mjs) alongside command changes. Each step has a `title` and a `body`. In the body, a string is explanation, `command` is typed into Pi and `prompt` is a request to Pi. Put only the text to copy into the last two. In explanations, backticks mark code and `**` marks a control on screen. `next` names the three guides that help most afterwards. Every guide must appear in the `next` list of another one. Verify that the safety reminder precedes installation and that the steps follow it. Search runs in the browser.

## Publish and verify

Select **GitHub Actions** in the repository's Pages settings and allow deployments from `main` in the `github-pages` environment. The [Pages workflow](../.github/workflows/pages.yml) runs daily at 12:23 UTC, on pushes to `main` and on manual dispatch from that branch. Only the deployment job can publish. A failed build leaves the last deployment in place. To roll back, revert the affected site change through the normal review process and publish that revision.

The canonical URL is `https://paf.firstpick.dev/`. Keep the `paf` DNS CNAME pointed to `firstp1ck.github.io`. Set `paf.firstpick.dev` as the custom domain in [the repository's Pages settings](https://github.com/Firstp1ck/pi-coding-agent-forge/settings/pages). Once GitHub finishes its DNS check and provisions the certificate, enable **Enforce HTTPS**. Then verify the homepage, `install.sh` and `sitemap.xml` over HTTPS. See [GitHub's custom domain setup guide](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site).

The site build copies [the installer](../install.sh) to the root of the Pages artifact. To verify the deployed script, run the homepage command from an empty directory with `XDG_DATA_HOME` set to a separate temporary directory for the shell that runs the script.

For Google Search Console, add a URL-prefix property for `https://paf.firstpick.dev/`. Put only the public HTML tag's `content` value in the Actions repository variable `GOOGLE_SITE_VERIFICATION`. Deploy, verify the property and submit `sitemap.xml`. The site does not include traffic data, cookies or analytics scripts.

## Skills downloads

With `--with-downloads`, the build checks the 100 most recent public GitHub releases for a matching skills ZIP and SHA-256 file. It skips drafts, prereleases and incomplete uploads. Offline builds and failed lookups link to GitHub Releases. When Pages builds before the release finishes, the next scheduled build picks up the new download.
