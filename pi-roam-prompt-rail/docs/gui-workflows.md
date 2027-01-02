# GUI workflows: Prompt Rail

## Workflows found

- **Find an earlier prompt:** turn the wheel over the rail, point at a line, press it, then press Back. The chat shows that prompt, and Back returns to where you were reading.
- **Press the same place again:** wheel the rail to an old prompt, press its line, wait, and press again without moving the pointer. The same prompt stays under the pointer, and no step is added for Back.
- **Go back after a wrong jump:** press a line, scroll the chat, press another line, then press Back. The chat returns to the exact place it was read at.
- **Reload or open a prompt in another tab:** reload after a jump, or press a line with Ctrl. The reload shows the same prompt, and the new tab opens at the chosen one.
- **Compare cards:** point at a line, leave the rail, and point at another line. Each card shows its own prompt and the start of its answer.
- **Read on the card:** point at a line and move the pointer onto its card. The card stays until the pointer leaves it. Turning the wheel over it closes it and scrolls the chat.
- **Go to a prompt by keyboard:** press Shift+Tab from the message field, move with Home and the arrow keys, and press Enter. The chat shows the prompt, and its line keeps the focus.
- **Put a card away by keyboard:** open a card with an arrow key, press Escape, then press Down. Only the card closes, and the next line opens its own.
- **Put a card away during an answer:** send a prompt, point at an older line, and press Escape with the focus still in the message field. The card closes, and the answer goes on.
- **Hold Escape on a card:** send a prompt, point at an older line, and hold Escape. Only the card closes. A new press in the empty message field stops the answer.
- **Close what is in front of a card:** open the model list or type `/`, point at a line, and press Escape twice. The list goes with the first press, the card with the second, and the answer goes on.
- **Select text under a card:** open a card with the keyboard and drag over the answer beneath it. The text is selected.
- **Read older prompts during an answer:** send a prompt, press an older line, then press Back. The chat stays at the older prompt while the answer grows, and Back returns to the answer.
- **Send while the agent works:** send a second message during an answer and watch the rail. The message gets one line when the agent takes it.
- **Make room or take it:** pull the sidebar's grip, or open and close the right pane. The rail goes when there is no room beside the text and returns when there is.
- **Use a wide touch screen:** tap a line, also a little off its middle, then press Back. The chat shows that prompt without a card, and Back returns.
- **Follow along on a touch screen:** swipe over the rail, tap a line, then scroll the chat. The rail keeps the line being read in view.
- **Send a file or an image:** drag it into the message, send it, and point at its line. The card names the file.
- **Comment on a passage:** select text in an answer, add a comment with Cite, send it, and point at the new line. The card shows the selected passage and the answer.
- **Use a skill:** pick a skill with `@`, add a question, send it, and reload. The card shows the skill's name and the question, before and after.
- **Read as a viewer:** open a session as a viewer, press a line, then press Back. Both work without a message field.
- **Write to people or use a side chat:** send a message in chat mode, then open a side chat. Neither adds a line, and the side chat has no rail.
- **Lose the connection:** go offline, press a line for a loaded prompt, then reconnect and reload. The jump and the reload both show the prompt.

## Workflows tested

| **Workflow** | **Evaluation** |
| --- | --- |
| Find an earlier prompt | PASS |
| Press the same place again | FIXED |
| Go back after a wrong jump | PASS |
| Reload or open a prompt in another tab | PASS |
| Compare cards | PASS |
| Read on the card | FIXED |
| Go to a prompt by keyboard | PASS |
| Put a card away by keyboard | PASS |
| Put a card away during an answer | FIXED |
| Hold Escape on a card | FIXED |
| Close what is in front of a card | FIXED |
| Select text under a card | FIXED |
| Read older prompts during an answer | PASS |
| Send while the agent works | PASS |
| Make room or take it | PASS |
| Use a wide touch screen | FIXED |
| Follow along on a touch screen | FIXED |
| Send a file or an image | PASS |
| Comment on a passage | PASS |
| Use a skill | PASS |
| Read as a viewer | PASS |
| Write to people or use a side chat | PASS |
| Lose the connection | PASS |

## Potential workflows

- Open a forked session, point at a prompt it took over, and press it.
- Point at a prompt, wait for a subagent's later report and answer, and read the card again.
- Copy a line's address and open it in another browser.
- Zoom the page, then point at a line and move onto its card.
