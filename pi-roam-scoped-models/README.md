# Scoped Models

Keep the models you use in a short list of favorites, and pick the model and its reasoning level in one window in Pi Roam.

![The model picker above the message box, with five favorite models, their keys and the reasoning levels of the chosen one](docs/screenshots/favorites-dark.png)

## What you can do

- Star the models you use. The picker opens with them instead of a list of every model.
- Open one provider at a time from the icons at the side, or search all of them at once.
- Choose one of the first nine models with Ctrl+1 to Ctrl+9, and set its reasoning level beside it.
- Put your favorites in your own order.
- Start with the models you enabled in the Pi terminal agent under `/scoped-models`.

## Install

Start Pi Roam first. This plugin requires Pi Roam 1.x (1.12.0 or later), not the Pi terminal agent. Once the package is published, run:

```sh
pi-roam plugin install npm:@firstpick/pi-roam-scoped-models
```

Before publication, run `pi-roam plugin install "$PWD"` from this package directory instead. Use only one source per plugin ID.

Run `pi-roam plugin off firstpick.scoped-models` to get Pi Roam's own picker back. Your favorites are kept.

## How to use it

1. Press the model's name below the message box.
2. Press a provider's icon at the left and then the star on each model you want to keep. If you have enabled models in the Pi terminal agent, press the star at the top left instead and choose **Add the models enabled in Pi**.
3. Open the picker again. It now starts with your favorites.
4. Press a model, then a reasoning level. Press Escape to go back to your message.

Type to search every provider. You can leave out dots and letters, so `gpt62` finds GPT-6.2 and `snnt` finds Sonnet. A favorite comes before other models that match as well.

![A search for "flash" with two favorites before the other matches](docs/screenshots/search-dark.png)

| Key | What it does in the picker |
| --- | --- |
| Ctrl+1 to Ctrl+9 | Choose that model |
| Ctrl+D | Add the marked model to your favorites, or remove it |
| Alt+Up, Alt+Down | Move the marked favorite |
| Right, Left | Go to the reasoning levels or the providers, and back |

On a Mac, use Cmd instead of Ctrl. You can change all but the last row under **Keyboard shortcuts** in your settings.

## Before you start

- **Favorites only shorten the list.** They don't limit which models you or your agents can use.
- **It replaces Pi Roam's model picker** everywhere, also in settings. After a Pi Roam update, a new feature of the original can be missing until this plugin has it too. Turn the plugin off if something doesn't work.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for where favorites are stored, which enabled models are taken over, the search, and troubleshooting.
