# Cite

Select text in an agent's answer to cite it in your next message, with a comment if you like, or to ask about it in a side chat. It brings T3 Code's "cite" to Pi Roam.

![The toolbar at a selection](docs/screenshots/toolbar-dark.png)

## Install

Start Pi Roam first. This plugin requires Pi Roam 1.x (1.10.0 or later), not the Pi terminal agent. Once the package is published, run:

```sh
pi-roam plugin install npm:@firstpick/pi-roam-cite
```

If Pi Roam reports that npm is unavailable, see the [folder install option](TECHNICAL.md#install-from-an-npm-tarball). Before publication, run `pi-roam plugin install "$PWD"` from this package directory instead. Use only one source per plugin ID. Check **Plugins** in Pi Roam to see that Cite is loaded.

`pi-roam plugin off firstpick.cite` takes it away at once. Until it is on again:

- Citations in drafts and sent messages show as their words, `@“the start of the text…”`. **Don't send a draft with a citation in it.** Pi would store the message without the cited text and the comment, and the agent would get those words alone.
- Side chats stay and work as subagents do, but their agent is no longer told that it is in a side chat.

## What you do

Select text in one answer, with the mouse, the keyboard or by touch. A toolbar shows below it once the selection is made. Tab goes into the toolbar, and from its last button on to your message.

- **Cite** opens a comment, which may stay empty. Enter saves the citation into your draft, Ctrl+Enter (Cmd+Enter on a Mac) also sends the whole message, Shift+Enter starts a line and Escape cancels.
- **Ask in side chat** opens a side chat beside the conversation, with the citation in its composer. You type the question there.

In the draft a citation is a chip with your comment, or the cited text without one. Its pencil opens the comment again. In a sent message, a press on the chip shows the whole text and the comment.

Only Save and Send write. A press or the focus elsewhere on the page closes the comment and **drops** what you typed, as Cancel does. Scrolling and switching to another window or tab don't close it. If the citation changed or left the message while its comment was open, nothing is saved or sent. The comment stays open and says so.

![The comment](docs/screenshots/comment-dark.png)

## What the agent receives

Cite sends the selected text as quoted reference material, along with your optional comment. **Ask in side chat** opens a subagent with the current conversation up to its last completed turn. Nothing runs until you send. Anyone who can read the session can see that subagent, and the main agent can message it.

## What isn't like T3 Code

- No microphone. Pi has no dictation.
- A press on a sent citation doesn't jump to the answer it came from. The page doesn't tell a plugin which stored entry an answer is.
- The side chat is no hidden thread. See above.
- Backspace next to a citation turns it into its words first, as it does with each mention in Pi. Select the chip to remove it whole.

No T3 Code source, icons or images are included.

See the [technical reference](TECHNICAL.md) for configuration, privacy and limitations.
