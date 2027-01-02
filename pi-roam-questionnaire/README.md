# Questionnaire

Agents in Pi Roam ask you their questions in a panel above the message field, wait for your answers, and carry on with them in the same turn.

![A question with three options above the message field in Pi Roam](docs/screenshots/single-dark.png)

## What you can do

- Answer several related questions in one go, one at a time, and go back before you send.
- Pick one option or several, or type your own answer.
- See what each option means and which one the agent recommends.
- Pick with Alt+1 to Alt+9 and go on with Enter.
- Answer later, from the panel, the conversation or your Inbox. The agent keeps waiting, even if Pi Roam restarts.

## Install

Start Pi Roam first. This plugin requires Pi Roam 1.x (1.10.0 or later), not the Pi terminal agent. Once the package is published, run:

```sh
pi-roam plugin install npm:@firstpick/pi-roam-questionnaire
```

Before publication, run `pi-roam plugin install "$PWD"` from this package directory instead. Use only one source per plugin ID. Check **Plugins** in Pi Roam to see that Questionnaire is loaded.

For the Pi terminal agent or OMP, use [`@firstpick/pi-package-questionnaire`](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-package-questionnaire/README.md) instead.

## How to use it

There is nothing to set up. Once the plugin is on, agents in every session are told to use the questionnaire when they need a decision from you. You can also ask for it:

> Before you start, ask me which database, checks and package name to use.

1. Pick an option or type your own answer. **Next** shows the next question.
2. On the last question, **Send answers** sends all of them. Nothing is sent before that.
3. **Dismiss** sends no answers. The agent is told not to guess them.

The arrow at the top right hides the questions while you read the conversation.

![A question that takes several answers](docs/screenshots/multi-dark.png)

## Before you start

- **Don't enter passwords, keys or other secrets.** Your answers are stored with the session, and the agent's model provider receives them.
- While the agent waits, a message you send waits too. The agent reads it after your answers. Press **Dismiss** if you would rather explain in a message.
- If you own this Pi and share a session, the questions can go to the others only. [Who may answer](TECHNICAL.md#who-may-answer) says how to be asked too.
- An agent can still ask in plain text. The plugin tells it to use the questionnaire but can't force it.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for keys, limits, who may answer, how to switch it off for one place, and troubleshooting.
