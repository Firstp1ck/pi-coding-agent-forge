# Discover Software technical reference

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Requirements and compatibility

This package supplies an Agent Skills workflow. It has no JavaScript runtime, npm dependencies, hooks, crawler or bundled search service. Pi discovers the skill after package installation. Other Agent Skills hosts can use the instructions when they support the required tools; installation and tool names vary by host. OMP and other hosts have not been verified for this package.

The host must provide live web search, source-page reading and an image-capable viewer. If actual UI images cannot be inspected, the default workflow returns no recommendations and explains the blocked requirement. Lack of shell access does not prevent a search when published screenshots or frames can be viewed through existing tools.

Existing `yt-dlp` and FFmpeg are optional ways to find YouTube videos and inspect representative frames. The workflow does not install them. Search access, media extraction and rate limits depend on your existing providers and environment.

The optional `frontend-design` skill guides GUI evaluation when your host makes it available. Otherwise the discovery skill uses its own visual criteria and reports that fallback. It does not install the companion or require it as an npm dependency.

## GUI assessment

GUI recommendations need an inspected application screen judged visually suitable for your task. The assessment covers readability, hierarchy, spacing, navigation, control consistency and clear actions, with specific observations and visible limitations. A marketing page alone does not qualify. Simple or native styling can pass, and a new project's age does not count against its design.

Each GUI result states a visual verdict and which evaluation guide was used. Screenshots establish visible design only. Demo sequences support the interactions they show. Keyboard support, semantic accessibility, unseen viewport sizes, saving and error recovery remain not assessed unless corresponding evidence was inspected. Missing behavioral evidence does not by itself exclude a visually suitable app. TUI and CLI tools receive an assessment suited to terminal output.

## Invocation and search scope

Ask in plain language for lesser-known, indie or hobby software, or invoke `/skill:discover-software`. Follow-ups retain your constraints. Ordinary named-product questions, library selection, candidate installation and app development use their normal workflows.

Each full run attempts a code-forge lane including a non-GitHub source, Reddit, X and Discord individually, and a blog/video/launch lane. It also varies vocabulary to find small or recent projects. An unavailable or excluded source is recorded rather than silently counted as searched. A narrow follow-up can update an existing list without restarting every source.

Public indexed search is sufficient to find leads. Platform APIs are optional. Existing Pi web-search or Brave tools can be used when configured. This package does not register those tools, configure keys or enable providers. Provider wrappers and native platform search have different coverage.

Discord coverage is limited to publicly accessible server/topic pages and eligible published content. A conversation summary is not an original message or access to server history. The workflow does not join servers or require an account to search public pages.

## Default filters and result sizes

Candidates must have a verified open-source license, free acquisition and core local use, documented CLI installation for a supported target, and inspected real UI judged suitable and appealing. Documented source builds and container commands can qualify. A terminal command that only opens a graphical installation wizard does not.

Local architecture and offline capability are assessed separately. A browser application running on localhost is labelled as a local server. Optional paid sync or extra features are acceptable when the requested local workflow remains free and usable. Required remote services for that workflow fail the local-use default.

An explicit waiver changes only the matching requirement. It does not waive the remaining filters. Age, a low star count, solo maintenance or an alpha label alone does not exclude a project or create a ranking penalty.

The minimums are at least 10 distinct qualified tools for a broad category and at least 5 for a niche category. These are not list-size caps: include additional qualified matches when found within the search and verification bounds. Count requests override those defaults. Editions, platforms and install methods do not count as separate tools. After accounting for source coverage, search can stop when the target is met; further search to establish saturation is not required. Search also stops at the declared bounds or when varied searches stop finding new qualified candidates. Shortfalls are explicit; failed candidates do not fill the list.

## Evidence and operational limits

Each recommendation links its canonical source, licensing/local-use material, exact installation page and inspected visual. Install commands are documented, not executed. Images are labelled as an inspected demo sequence, one demo frame or a still screenshot. Reading transcripts, cast JSON, SVG markup or video descriptions does not count as visual inspection.

Publications can show an older version or another platform. Those limitations must be disclosed. Published screenshots and demos do not establish successful installation, offline behavior or the reliability of the current build.

The host controls temporary media storage and resource limits. No persistent database, cache, account or package-specific configuration is required by this skill. Search terms and requested URLs are sent to whichever existing search/fetch providers you use. Do not include private information in those queries.

## Troubleshooting

- If the skill is missing, start a fresh Pi session and confirm the package is installed. The explicit skill name is `discover-software`.
- If a source is blocked, continue through accessible public search and primary project pages. Report the gap; do not bypass the block.
- If search results are irrelevant, try varied job/builder terms and one available independent provider within the budget.
- If video frames cannot be extracted, seek project-hosted GIFs or inspectable screenshots. A video link alone does not pass the visual requirement.
- If too few candidates qualify, report the actual count and reasons. Do not loosen the filters or reclassify a broad category to hide the shortfall.

## Updates and removal

Use your host's normal package management to update or remove the package. It registers no hooks or services and creates no candidate installations to undo. Keep your own search reports and inspected evidence if you need a durable decision record.
