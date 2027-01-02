# GUI workflows: Scoped Models

## Workflows found

- Choose a model and level: open the picker, choose a model, choose a thinking level and press Escape; the next message uses both and the focus is back in the message.
- Build and reorder favorites: open a provider, star models and move one with the keys; the picker opens with them in that order.
- Import the Pi terminal scope: open the empty favorites and take over the models enabled in Pi; they become favorites.
- Search and choose: type a part of a name or `provider/name` and press Enter; the best match of that provider is chosen.
- Use the keyboard: go from the search to the providers and the levels with Left and Right, then choose; the focused control stays in sight.
- Use changed shortcuts: give a picker command another key of one or two steps, open the picker and press it; the command runs.
- Recover from an unavailable model: open the picker after the chosen model is gone and choose another; levels are offered again.
- Add a provider: press the plus, fill in the provider and add a model; its tab appears in the picker.
- Search a provider whose name has a slash: type its whole name, a slash and a part of a model and press Enter; its model is chosen, not one of a provider with a shorter name.
- Fill the favorites to their limit: star or import more models, remove as many favorites as the picker says and repeat it; the models are saved.
- Star a model on a slow or refusing server: star it and wait; it is confirmed once it is saved, or the star goes back with the reason.
- Change the default model: open **Set default model…** or the settings row and choose a model or none; new sessions start with it.
- Use the command menu: open **Change model…** or **Thinking level…** and choose; the session changes.
- Use the picker in another role: open a session as an editor, participant or viewer and look for the model; only people who may change it get the picker.
- Use the picker in German: switch the language and open the picker; its controls have the names Pi Roam uses.

## Workflows tested

| **Workflow** | **Evaluation** |
| --- | --- |
| Choose a model and level | PASS |
| Build and reorder favorites | PASS |
| Import the Pi terminal scope | PASS |
| Search and choose | FIXED |
| Search a provider whose name has a slash | FIXED |
| Use the keyboard | FIXED |
| Use changed shortcuts | FIXED |
| Recover from an unavailable model | FIXED |
| Add a provider | PASS |
| Fill the favorites to their limit | FIXED |
| Star a model on a slow or refusing server | FIXED |
| Change the default model | PASS |
| Use the command menu | PASS |
| Use the picker in another role | PASS |
| Use the picker in German | FIXED |

## Potential workflows

- Change favorites in two browsers at the same moment.
- Reload the page while a favorite is being saved.
- Remove a provider and add it again, then star its models.
- Set the default model of one project.
