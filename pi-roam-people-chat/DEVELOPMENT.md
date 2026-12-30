# Development guide: People Chat

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

Use Node.js 26.15.1 or newer. From this package directory:

```sh
npm ci
npm run check
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/chromium npm test
CHROMIUM_BIN=/usr/bin/chromium npm run screenshots
```

To live-link the checkout, follow the [Forge development sync instructions](../DEVELOPMENT.md#pi-roam-plugin-development).

## How it works

- `contract.ts`: `PeopleChat { session, screen, place }`, a server object with a paged list (`list`, `more`) under Read, and `start`, `say` and `share` under Send. `startOver` is under Configure.
- `server.ts`: admits only a `person` principal, by that person's live `SessionAccess` answer. Agents' tools call as the session's worker, which is refused before any right is read.
- `sealing.ts`: the encryption, on Web Crypto, for the page and the server. PBKDF2 makes the chat key from the password, HKDF a key per message from a random nonce, the session and the writer. The rounds are a constant of the code, never read from the server. A message key is used once, so its AES-GCM vector is zero.
- `store.ts`: a table of sealed messages, keyed by session and a time-ordered message id, and one of locks (salt and a sealed check word). `add` and `startOver` name the lock's salt, so a page on an older password can't write into a new chat or delete it. A sweep at the start and then hourly deletes the rows of sessions that `Things.archivedOf` no longer lists. The plugin has no kind of its own, so Pi Roam tells it nothing when a session is deleted.
- `shared-text.ts`: what the agent reads. Every line is quoted under its writer's name, so a message can't pass for the sharer's words.
- `share` takes the message keys, opens the picked rows on the server, sends through `SessionControl` as the caller and then marks the rows. The page never supplies a quoted text or a name, so a quote is what was written. The request id makes a retry land once.

- `web/state.ts` keeps the chat key in an unstored page slot. Don't store it: the disk may be one an agent can read.
- `request.ts`, `worker.ts`, `web/request-form.tsx`: the agent's tool raises a request whose form is the chat itself. The messages go through `share`; the request's answer is only whether any did, because answers are stored. What was done is kept per request in a page slot until the reply is in: Pi Roam drops a reply given to a form that was read again meanwhile, and offering the picker then would send twice.

Pi Roam's `ChatEntry` isn't used on purpose. Its messages are entries of the conversation, and Pi puts every unheard one into the next input to the agent.

## What it relies on

The window finds the transcript by `data-transcript`, which is outside Pi Roam's plugin API, and marks it with `data-people-chat-over` to place the window inside. It uses an attribute because the Overview plugin sets and restores the element's inline `position`.

## Tests

`chat.test.ts` runs a real server with four people and a scripted model: who reads and writes, that no unshared message is in any entry of the conversation, that no message or password is in any file of the data directory, sharing, the sealing and the sweep. `window.test.ts` runs the page in Chromium, on a desktop and a phone, with the scripted model calling the tool.

The development SDK is Pi Roam 1.12.0. The tests also passed on 1.10.0, the oldest supported version.
