---
name: land-page
description: "Create distinct landing page concepts for the user's product or project so they can compare visual directions."
argument-hint: "[product, audience, count, or visual direction]"
disable-model-invocation: true
license: MIT
---

Build distinct working landing page concepts (default five, or the count requested) for the user's product or project, so the user can compare directions. Input is optional product, audience, brand, stack or style context after the command. Without it, derive the product and purpose from the project's existing files, or ask one concise question if the repository is empty.

## Fixed requirements

- Place the concepts on distinct routes (default `/1` through `/5`, or `/1`..`/<N>`), through the project's own router and conventions. Check these routes first. If one holds unrelated work, do not overwrite it. Explain the conflict and use the safest path that fits.
- Every page has a small switcher to the other concepts. It shows the active concept and works with the keyboard.
- Use the existing framework, components and dependencies. Ask before you add a framework or a major dependency.
- Every control that looks clickable does something.

## Distinct directions, not just palettes

Before you write code, note for each concept its idea in one sentence, layout, type, density, imagery and main interaction. If two concepts would look the same in grayscale, replace one. Share the switcher and routing code, but not the hero, the section order or the composition.

Start each concept from a different core reason someone needs this product—different user jobs, entry workflows, or value propositions grounded in the real project. Show it with one concrete interactive or domain-authentic example rather than generic placeholder copy.

Write final copy: what the product does for the reader, details that make it believable, and one clear call to action. Do not invent user numbers, testimonials, logos, prices or features the project contradicts. Avoid the generic look: purple gradients, floating blobs, a row of three identical feature cards.

Use the `frontend-design` skill if it is available. In any case: works at phone width without horizontal scrolling, visible focus, readable contrast, and reduced motion respected.

## Finish

Run the project's formatter, type check, tests and build. Look at all concepts at phone and desktop width, headless or in the host's preview, and click through the switcher on each. Fix what you see.

Report the idea behind each route in one line, the files, and the checks with results, including what you could not look at.
