# Changelog

## [Unreleased]

- **Google AI Ultra plan** monthly allowance now shows under **Limits** alongside Codex, Claude and Antigravity.
- Limits are read the way the Overview plugin does it: a failed request no longer empties the page, which keeps the last numbers and says from when they are, why, and when the next try is.
- The last limits are there again after Pi Roam restarts, and so is the wait after a refusal.
- An expired Codex or Claude sign-in is renewed by its own program, without a request to a model.
- Claude's limits are asked for every 5 minutes at most, or every minute with the round arrow. Anthropic often refused more.
- **Past 24h** no longer leaves out up to 15 minutes at its beginning. It can count up to 15 minutes more instead, and shows that first quarter hour apart from the hours.
- After you choose another time range, or more machines, the last numbers no longer stand under it while the new ones are read.
- **Limits** asks again by itself when the **Next try** it names is due. **Stop** and **Show limits** stay usable while limits are read.
- On a phone, a long model name no longer pushes the numbers out of sight.
- On a phone, a tap on the info button explains the API estimate.
- Reload a Usage page that was open during the update.

## [0.1.0]

First version: a page with the cost, the tokens and the limits of your coding agents.

- Reads the histories of Codex, Claude Code, Antigravity, Pi and Pi Roam on this device or other machines.
- Reads in the background when Pi Roam starts or the plugin is turned on.
- Cost at API prices per program, model and day, by type of token, with cache savings.
- What is left of Codex, Claude and Antigravity subscriptions, after you allow it.
