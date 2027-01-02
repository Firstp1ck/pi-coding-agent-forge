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

- `contract.ts`: `PeopleChat { session, screen, place }`, a server object. Under Read: the paged list, the caller's own key pair (`me`), the chat's keys as stored (`epochs`), the grants to the caller, `readers` and `stale`, with `setUp`, `give` and `discard`. Under Send: `start`, `renew`, `say` and `share`. `startOver` is under Configure.
- `server.ts`: admits only a `person` principal, by that person's live `SessionAccess` answer. Agents' tools call as the session's worker, which is refused before any right is read. `give` and `renew` ask for each receiver's access again, as the server: what a page claims about people doesn't count.
- `readers.ts`: one local object per session that follows `SessionAccess` for everyone with a key pair. `readers`: who may read and whether they have the newest key. `stale`: someone who has it may not read any more. An answer that isn't in yet counts for neither.
- `sealing.ts`: the encryption, on Web Crypto, for the page and the server.
- `store.ts`: `entries` (messages and the server's notes), `identities` (one key pair per person), `epochs` (a chat's keys, by `turn`) and `grants`. A grant's row stays when its person takes another key pair or gives the key back: they may still know it, so losing access must still make the chat stale. `add`, `give`, `renew` and `startOver` name the newest epoch, so a page that is behind can't write under an old key. A sweep at the start and then hourly deletes the rows of sessions that `Things.archivedOf` no longer lists. The plugin has no kind of its own, so Pi Roam tells it nothing when a session is deleted.
- `shared-text.ts`: what the agent reads. Every line is quoted under its writer's name, so a message can't pass for the sharer's words.
- `share` takes the message keys, opens the picked rows on the server, sends through `SessionControl` as the caller and then marks the rows. The page never supplies a quoted text or a name, so a quote is what was written. The request id makes a retry land once.
- `say` has no request id. The page keeps the sealed box until the server answered or the draft is edited, and sends the same one on a retry; `add` passes over a box that is among its writer's 20 newest rows, before it checks the epoch, since the first try may have been stored under a key that was replaced meanwhile.

- `web/state.ts` keeps the private key in a module's variable, as a `CryptoKey` that can't be exported. Don't store it: the disk may be one an agent can read.
- `web/keeper.tsx` is mounted with the title bar's button, so an open session lets people in with the window closed, and with the agent's request, which also opens from the Inbox. Every open page does it, each after a short random wait; the store passes over what another did first.
- `request.ts`, `worker.ts`, `web/request-form.tsx`: the agent's tool raises a request whose form is the chat itself. The messages go through `share`; the request's answer is only whether any did, because answers are stored. What was done is kept per request in a page slot until the reply is in: Pi Roam drops a reply given to a form that was read again meanwhile, and offering the picker then would send twice.

### Keys

```text
password + salt --PBKDF2--> AES key, which seals the private key (additional data: person, key pair id)
chat key --ECDH(one-time pair, reader's public key), HKDF(session, epoch, person, key pair id)--> grant
chat key --HKDF(nonce, session, writer)--> one key per message
```

- A key pair's id is a hash of its public key. Pages refuse a public key that doesn't match its id, and the server too.
- Each AES key seals one text, so its GCM vector is zero. The PBKDF2 rounds are a constant of the code, never read from the server.
- An epoch holds a check word, by which a page tells a wrong key, and `previous`: the key before it, sealed with this one. A reader needs one grant and follows `previous` back.
- `give` and `renew` take keys only from someone who has the newest one, by a grant to their present key pair. `renew` works only while the chat is stale, by the server's own look, and only if its maker gets the new key too: nobody else could hand it on.
- Access is asked right before the write, not in it. Someone who loses it in between has a grant, which makes the chat stale: the next `renew` deletes it. That takes a page of someone with Send and the newest key.
- `startOver` can't be repaired like that, so whoever seems to have no access is asked about again after two seconds, before their key stops counting.
- Grants of older epochs stay for those who still have access, so a page that seals a wrong `previous` can't take the past from them.
- Nothing proves who made a grant, and public keys aren't pinned: the server is trusted for both.

Pi Roam's `ChatEntry` isn't used on purpose. Its messages are entries of the conversation, and Pi puts every unheard one into the next input to the agent.

## What it relies on

The window finds the transcript by `data-transcript`, which is outside Pi Roam's plugin API, and marks it with `data-people-chat-over` to place the window inside. It uses an attribute because the Overview plugin sets and restores the element's inline `position`.

`web/chat-view.tsx` takes the newest message as read only when it is opened, its text ends within the list and the visual viewport, and `elementFromPoint` finds nothing over it. Pi Roam has no hook for an open dialog or another plugin's card, so it looks again until then.

## Tests

`chat.test.ts` runs a real server with four people and a scripted model: who reads and writes, that no unshared message is in any entry of the conversation, that no message, password or chat key is in any file of the data directory, letting people in, the new key after someone lost access, a forgotten password, sharing, the sealing and the sweep. `window.test.ts` runs the page in Chromium, on a desktop and a phone, with the scripted model calling the tool.

The scripted model answers by how many answers the conversation already has. Messages that wait together get one answer, so a later answer's place in the script depends on timing: raise a later request with `agentAsks`.

The development SDK is Pi Roam 1.12.0, whose test helpers the tests use; 1.10.0, the oldest supported version, has no `agentAsks`. Version 0.1.1 was also tested on 1.10.0.
