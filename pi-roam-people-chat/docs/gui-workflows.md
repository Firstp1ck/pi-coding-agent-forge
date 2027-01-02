# GUI workflows: People Chat

## Workflows found

- Start a chat: open the window, choose and repeat a password, press **Start the chat**; the field to write in opens.
- Correct a new password: enter a short or differing one, read the reason and enter it again; the password is saved.
- Write to people: type a message with Shift+Enter for a new line and press Enter; another person reads it on their page.
- Send messages to Pi: press the robot on a message, tick more, add a note and press **Send to Pi**; Pi gets those alone.
- Change your mind about sending: pick messages, then untick them or press **Cancel**; Pi gets nothing.
- Send a message again: pick one that someone else already sent and press **Send to Pi**; it names both senders.
- Answer Pi's request: open it in the session, tick a message, add a note and send; Pi gets that message and the request closes.
- Answer from the Inbox: open the request there, enter a password, wait for access and send a message; Pi gets it.
- Turn down Pi's request: open it and close it with Escape, then open it again and press **Decline**; nothing is sent.
- Let someone in: share the session and have them choose a password; they read the chat once someone with access is there.
- Take access away: remove someone from the session and write on; their page loses the chat and it has a new key.
- Lock and unlock: press the lock, enter a wrong password and then the right one; the messages are back.
- Replace a forgotten password: press **Forgot your password?**, choose a new one and wait; someone lets you in again.
- Start over: once nobody can read the chat, press **Delete all and start over** and start it anew; the old messages are gone.
- Start the chat from Pi's request: pick a message, have someone else start over, open the request and start the chat; nothing stays picked.
- Notice a new message: close the window, receive a message, open and unlock the window; the dot goes once it is read.
- Keep the dot behind a dialog: open **Share** over the window, receive a message and close the dialog; the dot stays until then.
- Keep the dot under another card: open the overview over the window, receive a message and close the overview; the dot stays until then.
- Keep the dot when the screen shrinks: zoom in on a phone until the last message is off the screen, receive one and zoom out; the dot stays until then.
- Read older messages: scroll up, press **Show older messages** and receive a new one; the place and the dot stay until the end.
- Use the chat on a phone: tap the title button, write and send, then tap outside; the message is sent and the window closes.
- Open the chat from another view on a phone: open Files, then tap the title button; the window shows over the chat.
- Open the chat as a tab: press **+**, then **People chat**; the same chat shows as a view.
- Use the chat by keyboard: open the window with the title button, write, send and press Escape; the focus returns to the button.
- Work beside other plugins: open the overview card and the chat's window together; both stay usable.
- Keep a message while offline: lose the connection and press Enter; the text stays in the field.
- Send again after a lost answer: lose the connection right after Enter, reconnect and press Enter again; the message is there once.
- Read a mark with long names: have several people with long names send a message to Pi and read its mark; the names wrap in the window.

## Workflows tested

| **Workflow** | **Evaluation** |
| --- | --- |
| Start a chat | PASS |
| Correct a new password | PASS |
| Write to people | PASS |
| Send messages to Pi | PASS |
| Change your mind about sending | PASS |
| Send a message again | FIXED |
| Answer Pi's request | PASS |
| Answer from the Inbox | PASS |
| Turn down Pi's request | PASS |
| Let someone in | PASS |
| Take access away | PASS |
| Lock and unlock | PASS |
| Replace a forgotten password | PASS |
| Start over | PASS |
| Start the chat from Pi's request | PASS |
| Notice a new message | PASS |
| Keep the dot behind a dialog | FIXED |
| Keep the dot under another card | FIXED |
| Keep the dot when the screen shrinks | FIXED |
| Read older messages | PASS |
| Use the chat on a phone | PASS |
| Open the chat from another view on a phone | FIXED |
| Open the chat as a tab | PASS |
| Use the chat by keyboard | PASS |
| Work beside other plugins | PASS |
| Keep a message while offline | PASS |
| Send again after a lost answer | FIXED |
| Read a mark with long names | FIXED |

## Potential workflows

- Send while Pi works, then press **Stop**: pick and send a message during a run and stop it; the message is back in Pi's message box.
