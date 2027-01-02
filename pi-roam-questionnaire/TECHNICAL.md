# Technical reference: Questionnaire

[Back to README](README.md) · [Development guide](DEVELOPMENT.md)

## Where the questions show

| Place | What you see |
| --- | --- |
| Above the message field | The questions of this conversation, one at a time. If the agent has asked twice, the older set comes first. |
| In the conversation | A card where the agent asked. It points to the panel, or offers **Answer…** when there is no panel. Afterwards it lists your answers. |
| **Inbox → Waiting for me** | The same questions, without opening the session. |
| The sidebar, with the [Thread Sidebar](../pi-roam-thread-sidebar/README.md) plugin | The session at the very top, marked **Needed**, until the questions are answered. Pi's own sidebar shows it as working. |

What you have picked and typed stays while you visit another session or hide the panel. Reloading the page clears it, but the questions stay. Each browser tab keeps its own: what you pick in one doesn't show in another, and the first answers you send count.

## Keys

| Key | What it does |
| --- | --- |
| Alt+1 to Alt+9 | Picks that option, also while you write in the message field. In a question with several answers, a second press takes it back. |
| Enter | Goes to the next question, or sends the answers on the last one. The focus must be on an option or in your own answer. |
| Tab, arrow keys, Space | Move between options and pick them, as in any form. Where a long question leaves no room for its options, it opens at its start, and Tab leads to them. |

Holding Enter or double-clicking **Next** goes on by one question, and never sends the answers of a question it has just brought up. On a touchscreen, a second tap on the button within 0.4 seconds counts as a double-tap and does the same.

With several conversations side by side, Alt and a digit go to the one you are working in. They do nothing while the panel is hidden or a menu or sheet is open over it. On a device without a keyboard they aren't shown.

To use other keys, change **Questionnaire: pick option 1** to **9** in Pi Roam's keyboard shortcuts. The panel shows the keys you have set.

## Answers

- A question takes one answer or several. Your own words replace the option in a question with one answer. In a question with several they count as one more.
- The agent can set how many answers a question needs, and can turn off your own words for it.
- A question that takes several answers and sets no minimum accepts none. The agent then gets an empty answer.
- One call holds up to 20 questions with 50 options each. Your own answer can have 4,000 characters. An emoji put together from several, such as a family or a flag, counts as several characters.

## Who may answer

Anyone with the Participant role or above in the session. The first person to answer or dismiss settles the questions for everyone. Viewers see the card but can't answer.

An owner of this Pi can be left out. **Share** then shows them as **Owner · from Global**: Pi Roam asks such an owner only where nobody else may answer, and does the same with its own question card. So once you give someone else the Participant role or above, the questions go to them, and you see only **Agent sent a request**. To be asked too, open **Share → Add access** in that session and give yourself Participant or above. This counts from the next questions on. For questions already asked, press **Stop** and have the agent ask again.

Everyone who can read the session can open the agent's step and read the answers there. The card itself lists them only for the person who gave them.

## How long it waits

The agent waits for up to 7 days. It uses no model requests in that time, and restarting Pi Roam doesn't lose the questions. After that it is told that nobody answered.

**Stop** ends the wait and takes the questions back.

## Switch it off

- **For one place:** open its **Settings → Agent tools → Questionnaire** and turn off **Ask with the questionnaire**. This applies there and below: agents can't ask with it from then on. Questions already asked can still be answered.
- **Everywhere:** `pi-roam plugin off firstpick.questionnaire`. Agents then ask in plain text or with Pi's own question card.

Answer or dismiss open questions before you turn off or remove the whole plugin. An agent that is still waiting may not get its answers after that.

Turn it on again with `pi-roam plugin on firstpick.questionnaire`. Update an npm install with `pi-roam plugin update npm:@firstpick/pi-roam-questionnaire`.

## Limitations

- Only a session's main agent gets the questionnaire. Subagents report to it, and it asks you.
- The message field can't be the answer box, as it is in T3 Code. Type your own answer in the panel.
- The agent's instructions for the questionnaire take up to about 1,000 tokens of context in each session.

## Compatibility

Tested with Pi Roam 1.10.0 and 1.12.0 in Chromium, at desktop and phone sizes. The page is in English and German.

If you also have the `questionnaire` skill of the Pi terminal package, agents may read it. Its question format works here. Its `resume` step doesn't exist here: to clarify something, dismiss the questions and send a message.

## Troubleshooting

**The agent asks in plain text.** Check that Questionnaire is loaded under **Plugins** and switched on in the place's settings. Then ask for the questionnaire by name.

**There is a card but no panel.** Press **Answer…** on the card, or answer in the Inbox. After a Pi Roam update this can mean that the page changed: please [report it](https://github.com/Firstp1ck/pi-coding-agent-forge/issues).

**The card says only "Agent sent a request".** The questions went to other people. See [Who may answer](#who-may-answer).

**The questions are gone.** Someone else answered or dismissed them, or the agent was stopped. The card says which.
