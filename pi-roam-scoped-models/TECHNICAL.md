# Technical reference: Scoped Models

[Back to README](README.md) · [Development guide](DEVELOPMENT.md)

## Where it shows

The picker is used wherever Pi Roam lets you choose a model: below the message box, on the start screen, in a project's settings and in **Session defaults**. Where you can't change the model, you see its name and level as text.

**Change model…** and **Set default model…** in the command menu list your favorites first, then each provider's models.

On a phone, the thinking levels are below the models, and every star shows. Opening the picker doesn't open the keyboard. Press the search field for that.

## Favorites

- They belong to you, not to a session or project. Every browser you sign in with has the same ones. Other people on the same Pi have their own.
- You can keep up to 200. Then remove one before you add another. Favorites that aren't shown in a place count too. You can remove them where their model is offered.
- A favorite belongs to one provider you signed in to. If that provider isn't available in a place, the favorite isn't shown there. It comes back where the provider is available.
- If you remove a provider and add it again, star its models again. Pi Roam treats it as a new provider.
- If you change favorites in two browsers at the same moment, the later change wins.

## Models enabled in Pi

While no favorite shows, an owner of the Pi can take over the models enabled in the Pi terminal agent. They come from `enabledModels` in `~/.pi/agent/settings.json` of the account Pi Roam runs as, or in the folder `PI_CODING_AGENT_DIR` names. The file is only read, and later changes to it aren't followed.

| Entry | What it adds |
| --- | --- |
| `anthropic/claude-opus-5-5` | that model of each Anthropic provider you have |
| `anthropic/claude-opus-5-5:high` | the same model. The level is left out, as favorites have none |
| `anthropic/*`, `*sonnet*` | every model that matches. `?` stands for one character |
| `lmstudio/qwen4-35b-a3b` | that model of a compatible endpoint named `lmstudio` or `LM Studio` |

Entries for providers or models you don't have in Pi Roam are skipped.

## Providers

- The nearest provider comes first: one in the session or project before one for the whole Pi.
- If you are signed in to the same provider twice, letters on its icon tell the two apart.
- **+** adds a model provider in the place you are in. In a session, that is the session. To add one for the whole Pi, use its settings.

## Thinking levels

Only the levels the chosen model has are listed. If you choose a model without your current level, it runs at the next higher one it has, or at its highest. Your own level is kept and used again with the next model that has it. This is Pi Roam's rule.

If the chosen model is no longer offered, no level can be set. The picker says so until you choose another model or this one is offered again.

**Default** marks the level that Pi Roam gives a model if none was chosen before. Your **Session defaults** can say otherwise.

## Search

Each word must match the model's name, its ID or its provider. Dots, dashes and accents don't matter. A whole word counts more than a part of one, and letters with others between them count least.

A provider's whole name before a slash limits the search to it: `openrouter/opus` finds only OpenRouter's models. If several names match, the longest counts, so a provider whose own name has a slash works too. The start of a model's ID counts too, so `openai/gpt` also finds OpenRouter's `openai/gpt-6.2`, after OpenAI's own models.

## Keys

The keys work while the picker is open, also while you type in its search. Under **Keyboard shortcuts** in your settings they start with "Model picker". A key can have one or two steps. A single letter without Ctrl, Alt or Cmd only works outside the search, where it is typed as text. A browser can keep a key for itself. If Ctrl+1 switches tabs, give that command another key.

## Languages

English and German. Pi Roam's language setting decides.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| The picker opens with a provider, not with favorites | None of your favorites is available in this place, or you have none. |
| **None of your favorites is available here** | Add the provider to this place or above it. |
| No offer to add the models enabled in Pi | It shows only for owners, only while the favorites are empty, and only if an enabled model is available here. |
| Pi Roam's own picker shows | Run `pi-roam plugin list` and check that the plugin is on. Another plugin can also replace the picker. Pi Roam then uses one of them and reports the other. |
| A favorite doesn't stay | The message under the list says why it couldn't be saved. |
