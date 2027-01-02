# Development guide: Session Titles

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

Use Node.js 26.15.1 or newer and a running Pi Roam for interactive checks. From this package directory:

```sh
npm ci
npm run check
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm test
CHROMIUM_BIN=/usr/bin/chromium npm run screenshots
```

The development lockfile uses the public Pi Roam 1.12.0 SDK. Runtime Pi Roam supplies its own host packages. To live-link the checkout rather than install a copy, follow the [Forge development sync instructions](../DEVELOPMENT.md#pi-roam-plugin-development). To inspect exactly what npm will ship, run `npm pack --dry-run` from the package directory.

Automatic titles run in the session’s worker (`first-prompt` in `src/worker.ts`), so they need no open page. Pi Roam itself renames a session made with `nameFromFirstMessage` after its first stored input. The worker watches the session’s name and acts when it equals `firstMessageName(first input)`, which mirrors `nameFrom` in Pi Roam’s sessions plugin; if a Pi Roam update changes that rule, automatic titles stop and `tests/automatic.test.ts` fails. It checks the name again before renaming. As in Pi Roam’s own naming, that read and the rename are two steps. The plugin API does not say who gave a name, so the text comparison and a one-minute age limit stand in for it. The limit also keeps a restarted worker from repeating a failed request: workers idle for five minutes before they stop. A crash or plugin reload within that minute may repeat it.

The automatic request counts as `WorkerBusy`. The chat model is the main conversation’s own (`conversation.agent().model`); the session settings only give the default for new conversations. GPT Luna stands in only when `requestRoute` is equal for both, because one provider may give its models separate addresses, keys or headers. A manual request aborts the automatic one.

For a regenerated title, the worker follows every page of the fork-aware main history, including turns before the chat model’s last compaction. It uses one title request. The transcript is limited to 24,000 UTF-16 code units or one third of the model’s context window after reserving 1,024 tokens, whichever is smaller. When the transcript exceeds that budget, the worker shares the space among turns or samples evenly across the timeline.

The panel keeps a session’s request and its answer in a page slot (`suggestions` in `src/web.tsx`), because closing the panel or showing another session unmounts it while the call goes on. With it goes what the request was sent to, and the session row’s `touchedAt` (its newest input or final answer) at that moment: a later one means the suggestion is older than the conversation. Side chats at the top level count there too, so a new one also shows the note.

The tests cover automatic naming against a disposable Pi (model and address choice, request content, chosen names, a rename or manual request during generation, an idle worker, a failed request), history pagination, the transcript budget and privacy filters. Browser tests exercise model selection, the named provider, chronological request text, preview-before-rename, closing the panel during a request, and German in a disposable Pi.
