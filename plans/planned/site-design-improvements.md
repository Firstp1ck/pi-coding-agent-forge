# Improve the Pi Forge website

## Problem and result

Visitors have to scroll past setup text before they can search the catalog, every install command on the cards is cut off inside the package name, and tool pages put long warnings far above the install command. A design review produced 39 drafts. This plan builds the 35 accepted ones.

Afterwards a visitor can search and copy the skills installer on the first screen, read the package name in each command, and see the main risk beside the install command.

Out of scope: larger pictures on all cards (10), corrected group counts (20), guide steps above the screenshot (25) and links to all ten agents on the bundle page (32).

## Rules for every step

- The site stays a static build that works without JavaScript. Keep the dark look, the orange accent and the current fonts.
- Nothing may scroll sideways between 360 and 1440 px. Touch targets on phones are at least 44 px high. Keyboard focus stays visible and is never covered by a sticky bar.
- Old links keep working, including `#pi-roam`, `#guides`, `#catalog`, `#install`, `#omp`, `#download`, `#portable-<agent>` and `#host=…`.
- A right arrow stays on this site, a diagonal arrow leaves it, and a down arrow jumps within the page.
- Safety information may be reordered or folded, never removed.
- Change tests only where the intended behavior changed, and add a test that fails without the change.

## Steps

### Step 1: frame shared by all pages

- **11** Add "Other agents" to the header and mark the current section. Pi Roam opens its own page. On phones the links get their own row.
- **27** A plugin page leads back to the Pi Roam plugin list through a path (Catalog / Pi Roam plugins).
- **28** Show "New" instead of 0 downloads for a tool released in the last 30 days, on cards and tool pages.
- **34** One meaning for each arrow.
- **38** Center a command beside its Copy button.
- **39** A footer with links to every main section.

### Step 2: search on the home page

- **01** The search field and the skills install command are both fully visible without scrolling at 1440×900 and 390×844. The three hero buttons stay. The installer becomes compact, and the agent links move below the popular tools.
- **05** Tools with the search term in the name come first, under their own heading. Whole words rank before parts of words.
- **06** Search and filters stay in reach while scrolling. On phones, header and bar together use at most 120 px.
- **08** Type filters show counts and the type shapes, and replace the separate inventory line.
- **13** Phones show two cards per type before "Show more". The button names the right number.
- **21** When nothing is found, repeat the term, offer suggestions and put the clear button in the message.
- **37** Put the date next to the ranking.

### Step 3: catalog cards

- **03** The package name is always the readable part of a command. Copy still copies the full command.
- **04** Remove the publisher, the monthly count and the npm and report links from cards. Step 4 adds both links to the tool page.
- **29** Larger screenshots on the Pi Roam plugin page only.
- **33** The guide icon sits beside the title.
- **35** The zoom button no longer covers the picture's symbol.

### Step 4: tool page and safety notes

- **02** The warning and the install command sit side by side, both on the first screen at 1440×900. On phones the key warning comes directly before the command.
- **07** The key risk is always visible. Every further note shows its heading, and its text opens on click. Without a heading, a note stays open.
- **09** Usage hints move to a neutral list. Anything about files, commands, access, credentials, cost, private data or outside services stays in the warning. In doubt it stays a warning.
- **18** Facts in one line, separate from the back link. The package name links to npm, and a report link joins the documentation links.
- **22** On tool pages only the main install command gets the orange Copy button.
- **30** A plugin's warning links to the guide and the source it mentions.

### Step 5: portable skills and agents

- **14** The skill list uses the full width and says what each skill does. The whole row links to the setup of that skill for that agent. On phones the setup check comes first.
- **15** Numbered agent setup. Sharing with other agents is optional and folded.
- **16** Agent buttons instead of ten rows, with today's rows as the version without JavaScript.
- **17** Name all supported agents in the header of the tool page.
- **19** The compatibility table shows only what differs.

### Step 6: guides and the skills bundle

- **12** Guide steps have titles, and commands and prompts have their own Copy button.
- **26** No gap in the guide sidebar, and three next guides instead of seven.
- **31** Project, user and ZIP install side by side on the bundle page.

### Step 7: checks, related tools and screenshots

- **23** Show at a glance which version was checked in OMP. If the current version is unchecked, visitors can ask for a check or report that it works. The form opens a prefilled GitHub issue that they can edit before sending. It works without JavaScript, and the site itself never marks anything as checked.
- **24** Two or three real related tools at the end of each tool page, with a reason.
- **36** The whole screenshot card opens the larger view. There is no extra button.

## Order

Step 1 comes first because it changes what every page shares. Steps 2 to 4 run in parallel, then steps 5 to 7. Each step gets its own branch and an independent review before it joins this branch.

## Done when

- All accepted changes are visible in the built site on desktop and phone.
- The site tests, the personal-reference check and a browser check of the changed controls pass.
- `site/README.md` describes new data files that contributors maintain.

## Problems

None so far.
