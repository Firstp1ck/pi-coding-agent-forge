# Technical reference: Prompt Rail

[Back to README](README.md) · [Development guide](DEVELOPMENT.md)

There is nothing to configure, and no command.

## Who sees it

Everyone who may read the session, a viewer too. The lines and cards show only what the chat itself shows.

## What gets a line

| In the chat | Line |
| --- | --- |
| A message a person sent to the agent, yours or another person's | Yes |
| A message sent while the agent works | Yes, once the agent takes it |
| A message to the other people in the session (chat mode) | No |
| A message from another session's agent, a subagent's report, a plugin's news | No |
| Something you sent by pressing a button in a widget | No |

A session forked from another one also has lines for the prompts it took over.

## What the card shows

- **The prompt:** its first line with text, at most 200 characters. A file you attached is there by its name, not its content.
- **The answer:** the start of the agent's final answer, at most three lines, without Markdown marks. Notes the agent wrote before using a tool don't count.

If a subagent reports later and the agent answers again, the card shows the later answer. Once another session, a plugin or a widget writes to the agent, its answers no longer belong to your prompt, and the card stays as it was.

The card stays while the pointer is on its line or on the card. It closes when the pointer leaves both, when you press the line, with Escape, and when you turn the mouse wheel over the card. That turn scrolls the chat too. A card opened with the keyboard closes when you leave the line, and the mouse reaches the chat under it.

There is no answer in the card while the agent still works, or when the run was stopped, failed, or was cut off at the model's output limit.

## Going to a prompt

The chat puts the prompt about a quarter down from the top. It stays there while the agent goes on writing below. The first prompts of a chat can be higher, and the last ones lower, because there is nothing more to scroll.

Each jump to another prompt is one step for your browser's Back button. Pressing the same line again adds none. A line is a link, so you can also open it in a new tab or copy its address.

## Which line is brighter

It is the newest prompt at or above a place about a quarter down the chat. At the end of the chat it is always the last prompt.

## Keyboard

The rail is one stop for the Tab key, before the message field.

| Key | What it does |
| --- | --- |
| Up, Down | Go to the line above or below and show its card |
| Home, End | Go to the first or last line |
| Enter | Go to that prompt in the chat |
| Escape | Close the card |

Escape also closes a card you opened with the mouse. One press does one thing, however long you hold the key: an open dialog, menu or list of suggestions goes first, then the card. With none of them open the key is Pi's again: in an empty message field it stops the run.

## Limits

- **Room:** the chat needs to be at least 912 pixels wide at the browser's normal text size. The text column takes 832 of them.
- **Many prompts:** the rail takes at most 60% of the chat's height. With more prompts than fit, turn the mouse wheel over the lines to scroll them. The line you are reading at stays in view. Once you scrolled the lines or pressed one, they stay where they are until you read on to another prompt.
- **Subagents:** a subagent's own tab has no rail. Neither has a side chat.
- **Touch:** there is no card on a touch screen. On a wide tablet, a tap on a line goes to the prompt. The lines stand further apart there, 24 pixels instead of 10, so fewer fit at once. Swipe over them to see the rest.
- **Language:** English and German, as Pi Roam is set.

## Privacy

The list is made from the session's stored messages on the machine that runs the session. The plugin stores nothing of its own and sends nothing to a model or another service.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| No lines | Widen the window or close the side pane. Then check under **Plugins** that Prompt Rail is loaded, and that the chat has a prompt a person sent |
| No lines after a Pi Roam update | That Pi Roam may have changed how it draws the chat. Update the plugin. The chat itself isn't affected |
| A card without an answer | The run is still going, or it was stopped, failed, or was cut off at the model's output limit |

## Turning it off and updating

`pi-roam plugin off firstpick.prompt-rail` takes the lines away. To update an npm install, use `pi-roam plugin update npm:@firstpick/pi-roam-prompt-rail`.
