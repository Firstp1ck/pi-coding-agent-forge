# GUI workflows: Questionnaire

## Workflows found

- **Answer and send:** pick options question by question, go back to correct one, press Send answers. The agent gets exactly the final picks, and the card shows them after a reload.
- **Correct a refused answer:** press Next with too few or too many picks, then fix them. The panel says what is wrong and goes on once it fits.
- **Double-click Next:** pick an option, double-click Next. The next question shows, and nothing is sent.
- **Hold Enter:** pick an option by key, hold Enter. The next question shows, and nothing is sent until Enter is pressed again.
- **Send right after Enter:** go on to an optional last question with Enter, click Send answers at once. The answers are sent, the last one empty.
- **Double-click Send answers:** answer all questions, double-click Send answers. The agent gets the answers once.
- **Type your own answer:** pick an option, then type words of your own and press Enter. They replace the option, or count as one more where several are allowed.
- **Reach the length limit:** type more than 4,000 characters, emoji included, then shorten the text. It is refused above the limit and sent whole at it.
- **Press Escape while typing:** type an answer, press Escape, then Enter. The agent isn't stopped, and the text is sent.
- **Come back to a draft:** answer part of the questions, visit another session or hide the panel, then return. The question, the picks and the text are still there.
- **Reload in the middle:** pick and type, then reload. The questions start again at the first one, without the picks.
- **Answer in a second tab:** start in one tab, answer in another. The first tab closes its panel, and only the sent answers count.
- **Answer from the Inbox:** open the questions under Waiting for me, answer them by keyboard and send. The row goes, and the agent goes on.
- **Move between panel and Inbox:** pick in the panel, change it in the Inbox, return to the session. The panel shows the change.
- **Answer by touch:** on a phone, swipe through 50 options, tap one, go through 20 questions and send. The agent gets the option that was tapped.
- **Read a long question on a phone:** tap Next to a question longer than the screen. It shows from its start, and swiping down reaches the options.
- **Read a long question by keyboard:** on a small screen, press Enter to go on to a question longer than it, then Tab. The focus is on the question, then on its first option, in the panel and in the Inbox.
- **Change a pick by the arrows:** go on by Enter or back with Back, then press an arrow key. The pick moves on from the option that has the focus, in the panel and in the Inbox.
- **Answer as a Participant:** open a shared session, answer and send. The agent gets the answers, and a Viewer can read but not answer.
- **Answer as the owner of a shared session:** give yourself a role under Share, have the agent ask, then answer. The questions show for you as for the others.
- **Be second in a shared session:** start an answer while another person sends theirs. The panel goes, and the card names who answered.
- **Dismiss the questions:** pick an answer, press Dismiss. The agent is told that there are no answers and not to guess.
- **Work by keys while writing:** type a message, pick with Alt and a digit, go on with Enter. The message is neither changed nor sent.
- **Use your own keys:** change or remove a key for an option, then press the old and the new one. Only the new one works, and the panel shows it.
- **Press keys under a dialog:** open the search, press an option's key, close the search and press it again. Only the second press picks.
- **Write a message meanwhile:** send a message while the questions are open, then dismiss them. The message waits and goes out after them.
- **Stop the agent:** go to the second question, press Stop. The panel goes, and the card says that the questions are closed.
- **Switch the tool off meanwhile:** turn the questionnaire off while questions are open, then answer them. The answers arrive, and new calls get no panel.
- **Use it beside other plugins:** answer with the Thread Sidebar open. The session is marked until the answers are sent.

## Workflows tested

| **Workflow** | **Evaluation** |
| --- | --- |
| Answer and send | PASS |
| Correct a refused answer | PASS |
| Double-click Next | FIXED |
| Hold Enter | FIXED |
| Send right after Enter | FIXED |
| Double-click Send answers | PASS |
| Type your own answer | PASS |
| Reach the length limit | FIXED |
| Press Escape while typing | PASS |
| Come back to a draft | PASS |
| Reload in the middle | PASS |
| Answer in a second tab | PASS |
| Answer from the Inbox | PASS |
| Move between panel and Inbox | PASS |
| Answer by touch | PASS |
| Read a long question on a phone | FIXED |
| Read a long question by keyboard | FIXED |
| Change a pick by the arrows | FIXED |
| Answer as a Participant | PASS |
| Answer as the owner of a shared session | PASS |
| Be second in a shared session | PASS |
| Dismiss the questions | PASS |
| Work by keys while writing | PASS |
| Use your own keys | PASS |
| Press keys under a dialog | PASS |
| Write a message meanwhile | PASS |
| Stop the agent | PASS |
| Switch the tool off meanwhile | PASS |
| Use it beside other plugins | PASS |

## Potential workflows

- Type an answer on a real phone with the on-screen keyboard open.
- Answer with a screen reader.
- Send the answers while the connection is lost, then reconnect and check that they arrived once.
- Answer from the card where the page has no message field.
- Keep two conversations with open questions side by side and answer both by keys.
