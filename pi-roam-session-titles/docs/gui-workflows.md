# GUI workflows: Session Titles

## Workflows found

- **Automatic title:** start a session, send the first prompt, and the sidebar shows a generated title that survives a reload.
- **Rename during the automatic title:** send the first prompt, rename the session before the title arrives, and your name stays.
- **Regenerate and apply:** open the panel, pick a title model, generate, review and apply; the sidebar shows the new title.
- **Check the destination:** open the panel with the latest GPT Luna offered by several providers, read the named model and provider, generate, and the text goes there.
- **Close during a request:** generate, close the panel, open it again, and it shows the running request and then its suggestion.
- **Change session during a request:** generate, open another session, come back and open the panel, and the suggestion is there.
- **Return to an older suggestion:** generate, close the panel, send a new message and open the panel again; it says there are newer messages, and Regenerate includes them.
- **Change the chat's provider during a request:** generate, change the chat's model on a second page, and the panel keeps naming the provider the text went to, then also the one Regenerate would use.
- **Fail after the chat's provider changed:** generate, change the chat's model on a second page, let the request fail and open the panel; it names the provider of the last attempt and the next one.
- **Discard a suggestion:** generate, close the panel, reload, and the session keeps its name.
- **Recover from an obstacle:** generate in an empty session or with a failing or missing model, read the reason, send a message or pick another model, and generate again.
- **Rename from a second page:** generate, rename the session elsewhere, and the suggestion can't be applied until you regenerate it.
- **Keyboard only:** tab to the sparkle, open the panel, generate, tab to Apply title and press it; the focus returns to the sparkle.
- **Phone:** tap the sparkle, generate, tap Apply title and open the sidebar; the new title is there.
- **Shared session:** open it as an editor and generate a title; as a participant or viewer, look for the action and find none.
- **Long conversation:** send several long or Unicode messages, generate, and the title covers the whole conversation.
- **German:** set the browser to German, open the panel and generate; controls, hints and errors are German.
- **Change the language after a failed request:** generate without success, switch the language, and the error is in the new language.
- **Footer beside other plugins:** open a session with other plugins loaded, compare the footer's controls and open the panel; they share one line and the panel fits.

## Workflows tested

| **Workflow** | **Evaluation** |
| --- | --- |
| Automatic title | PASS |
| Rename during the automatic title | PASS |
| Regenerate and apply | PASS |
| Check the destination | FIXED |
| Close during a request | FIXED |
| Change session during a request | FIXED |
| Return to an older suggestion | FIXED |
| Change the chat's provider during a request | FIXED |
| Fail after the chat's provider changed | FIXED |
| Discard a suggestion | PASS |
| Recover from an obstacle | PASS |
| Rename from a second page | PASS |
| Keyboard only | PASS |
| Phone | PASS |
| Shared session | PASS |
| Long conversation | PASS |
| German | FIXED |
| Change the language after a failed request | FIXED |
| Footer beside other plugins | FIXED |

## Potential workflows

- Lose the connection during a request, reconnect, and open the panel again.
- Generate a title in a session whose messages hold only attachments, then add text and try again.
