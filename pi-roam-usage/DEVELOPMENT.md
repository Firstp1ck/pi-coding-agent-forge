# Development guide: Usage

Contributor-only implementation, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

Use Node.js 26.15.1 or newer. From this package directory:

```sh
npm ci
npm run check
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm test
CHROMIUM_BIN=/usr/bin/chromium npm run screenshots
```

Tests use disposable Pis with made-up histories (`tests/histories.ts`) and stand-ins for the price list, the limits' servers and `agy`. They read nothing of the account they run as. To link the checkout into a Pi, follow the [Forge development sync instructions](../DEVELOPMENT.md#pi-roam-plugin-development).

## Parts

| File | What |
| --- | --- |
| `src/scan.ts` | the reader: a program of its own that runs on the machine |
| `src/machine.ts` | copies the reader to the machine, runs it, follows its progress |
| `src/report.ts`, `src/prices.ts` | records to a report for one range, with costs; pure |
| `src/limits.ts` | the readings of `@firstpick/pi-utils/usage-limits` as the page's limits, and their place in the store |
| `src/histories.ts`, `src/price-list.ts` | the answers and the reads under way, shared by everyone who asks; the held price list |
| `src/server.ts`, `src/own.ts`, `src/store.ts` | `Usage { machine }`, `PlanLimits {}`, their shapes and what is stored |
| `src/web.tsx`, `src/web/route.ts` | the modal route `firstpick.usage.page`, the command, the sidebar button |
| `src/web/foot.ts`, `src/web/icon.tsx` | the icon in Thread Sidebar's foot. The registry is declared as in its `src/contract.web.ts`; without that plugin its value is `undefined`, and the button below Search shows |
| `src/web/read.ts`, `src/web/summary.ts` | what the page asks for, and several machines' reports as one |
| `src/web/page.tsx`, `history.tsx`, `chart.tsx`, `limits.tsx` | the views |

## The reader

`scan.ts` is copied as `scan-<hash>.mts` and run with `node <file> --scan <options>`. It prints one JSON answer (`ScanAnswer`), and `{"done":…,"total":…}` lines, in bytes, on stderr. It must import nothing but Node and use only TypeScript that Node can strip. Facets import only its types: a facet's build refuses `import.meta.url` and dynamic imports, so `own.ts` repeats its constants and `scan.test.ts` compares them.

The facet finds the file through `pluginFile("src/scan.ts")` from `@earendil-works/chord/plugins`, relative to the package folder. Pi Roam's docs call this name not approved yet. If it goes, the reader has to be built into the server facet as text.

- **Cache.** `history.json` holds, per file, its records, how far it was read, a hash of the 64 bytes before that, and the parser's state. A file that only grew is read from there. Another inode or hash starts it anew. Raise `CACHE_VERSION` when a record or a parser changes.
- **Cut off.** A long read writes the cache every ten seconds.
- **Counting once.** A record's key is a hash of the answer's own id. Copies in other files merge by the largest of each count, since Claude Code writes an answer's usage while it still grows.
- **Records** are per quarter hour, so days in any time zone can be summed, and carry how many of `PROMPT_STEPS` the prompt was over, for models with a price for long prompts. `24h` counts from the quarter its 24 hours began in, which is a period of its own before the hours. Exact times would need another record and a new cache, which loses what the programs have deleted since.
- **Codex** lines are judged by their first 400 bytes, as tool output can make them very long. `token_usage_record` lines count by their response id. Older sessions have only `token_count` totals, which repeat, and which a forked session copies within a second of its start.
- **Antigravity** has no published schema. The protobuf field numbers are in `readAntigravity`.
- **Pi Roam** has no interface for this. The reader opens each session's `store.sqlite` read-only and reads the table `pi.harness.durable:entries`. A change there makes Pi Roam's usage disappear or show as unreadable files. Check it after each Pi Roam upgrade.

Reading is spread over up to four threads if there is more than 64 MB to read.

How these programs write their usage, and the design of the page, follow [T3 Code](https://github.com/pingdotgg/t3code) (MIT License, Copyright (c) 2026 T3 Tools Inc.). The code here is written anew.

## The object

`Usage { machine }` is for people. Each call checks **Use** on the machine at the Pi workspace. `PlanLimits {}` is for people who have **Manage** on a **Google AI Ultra plan** model provider at Pi; the server holds that provider through `thingAs(self, ModelProvider)` to authorize and query `v1alpha:getUsagePerUserQuota`, keeping readings in the same store under `account: "google"`.

| Method | Answer |
| --- | --- |
| `history({ range, until, timeZone, fresh, shown })` | `ready` with a `Report`, and `newer` while the next read is under way: the page shows it and asks again with `shown`; `reading` with the bytes so far after at most 1.5 seconds, and the page asks again; `failed` |
| `limits({ account, fresh })` | `none`, `off` (not allowed by this person), `unavailable`, or `ready`, with `failed` when the numbers are kept ones |
| `allow({ account, on })` | stores or removes the permission |

The object `firstpick.usage.start` reads this device as the plugin goes live, through `OneThing`, and aborts the reads when it ends. A machine is read once for all who ask, and a read outlives the page that started it. The answer stays in memory for a minute (`fresh`: 10 seconds). How limits are read, renewed and kept, and what the waits are, is in the [development guide of `pi-utils`](../pi-utils/DEVELOPMENT.md#usage-limits), which Overview shares. To try unpublished changes of it, see [Overview's guide](../pi-roam-overview/DEVELOPMENT.md).

## Comparing with T3 Code

On a machine with T3 Code, its CLI is a good check of the parsers:

```sh
t3 usage tokens --since 2026-12-01 --until 2026-12-30
```

Its days are in UTC. On one machine with 19 GB of history, Claude Code's tokens for that month were identical per model. Codex's were identical in total, with 0.26 million of 13 billion tokens under another model. Antigravity's differed by less than 0.1 %. T3 Code doesn't read Pi Roam's sessions.
