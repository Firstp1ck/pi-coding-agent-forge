# Technical reference: Cite

[Back to README](README.md)

## What the agent gets

The cited text as a copy of the selection gives it, marked as quoted reference material from an earlier answer and not as an instruction, then your comment as your own words. Both are escaped, so neither can end its part of the message. "As a copy gives it" means:

- Blank lines before it and spaces after it are left out.
- A formula is its TeX, whole and once (`$E = mc^2$`).
- A path shown as a chip is the file's full path.

The message itself names the citation by the first 60 characters of the text, with `‹ ›` for `< >`.

One citation takes up to 8,000 characters of text and 4,000 of comment. The toolbar says so when a selection is longer. An emoji put together from several, such as a family or a flag, counts as several characters. Pi reads 20 mentions per message, citations and attached files included, and Cite adds none past that. It counts again when you save. With many long citations in one message Pi's own limit can cut the end of one. The agent is then told so.

## The side chat

It starts from everything said up to the last finished turn. Its model, thinking level, folder and tools are those the conversation has now. If the agent is still in its very first turn, it starts empty and holds only your citation. Nothing runs until you send, and an answer to you is not reported to the main agent.

![The side chat](docs/screenshots/side-chat-dark.png)

- In Pi it is a conversation like a subagent's: listed under Subagents above the composer, archived there, and visible to everyone who can read the session. The main agent sees it in its list of subagents.
- **The main agent can write to it**, as to each subagent. Pi reports the answer to such a message back to the main agent. A plugin can't prevent that. The side chat's agent is told the difference, and to message other agents only if you ask.
- It opens with no more tools than the conversation it came from has at that moment. Where that can't be made sure, it isn't opened: it goes to the archived subagents without tools. You can restore it to read it, but it never runs a tool.
- Until its tools are checked, no tool runs in it, whoever writes there. That takes a moment after it appears in the list.
- From then on it has its own settings, as a subagent does. Tools taken from the first conversation later stay in the side chat.
- If opening one fails half-way, a record of it can stay in the session's store. It is in no list and runs nothing.
- Its agent can't start subagents of its own, as no subagent can. You can open another side chat from an answer in it, if you may open one at all. It starts from what was said in this one.
- **Who may open one:** a person with both Send and Configure on the session's agents, which is an Editor. That is the level Pi asks of the session's own agents for starting a subagent. Others get Cite alone. A reader without a composer gets no toolbar.

## Disabling and updating

`pi-roam plugin off firstpick.cite` disables the toolbar. Avoid sending unsent drafts with citation chips while the plugin is disabled: the original text and comment will be omitted. Re-enable it with `pi-roam plugin on firstpick.cite`. To update an npm install, use `pi-roam plugin update npm:@firstpick/pi-roam-cite`.

## Install from an npm tarball

If the running Pi Roam cannot find npm, use the npm CLI on the Pi Roam host to download the published package and register the extracted folder. Keep that folder: Pi Roam runs the plugin from there and does not manage updates for it.

```sh
base="$HOME/.local/share/pi-roam-plugins"
mkdir -p "$base"
plugin_dir=$(mktemp -d "$base/pi-roam-cite.XXXXXX")
artifact=$(npm pack --silent --pack-destination "$plugin_dir" @firstpick/pi-roam-cite)
tar -xzf "$plugin_dir/$artifact" --strip-components=1 -C "$plugin_dir"
pi-roam plugin install "$plugin_dir"
```

To replace this copy later, remove the old folder source in **Plugins** before installing the new one. This keeps plugin data but avoids loading the same ID from two locations.

See the [development guide](DEVELOPMENT.md) for contributor setup and validation.
