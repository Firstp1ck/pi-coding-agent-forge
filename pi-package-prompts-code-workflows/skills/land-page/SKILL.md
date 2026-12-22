---
name: land-page
description: "Create five distinct landing pages for a second-brain note-taking app"
argument-hint: "[brand, stack, or visual direction]"
disable-model-invocation: true
---

Build five working landing page concepts for a note-taking app that acts as a second brain, so the user can compare directions. Input is optional brand, stack or style context after the command. Without it, use the project's.

## Fixed requirements

- The pages are at `/1`, `/2`, `/3`, `/4` and `/5`, through the project's own router and conventions. Check these routes first. If one holds unrelated work, do not overwrite it. Explain the conflict and use the safest path that fits.
- Every page has a small switcher to the other four. It shows the active concept and works with the keyboard.
- Use the existing framework, components and dependencies. Ask before you add a framework or a major dependency.
- Every control that looks clickable does something.

## Five directions, not five palettes

Before you write code, note for each concept its idea in one sentence, layout, type, density, imagery and main interaction. If two concepts would look the same in grayscale, replace one. Share the switcher and routing code, but not the hero, the section order or the composition.

Start each concept from a different answer to why someone needs this app: finding a half-remembered note, connecting ideas, capturing quickly, thinking on paper, trusting that nothing gets lost. Show it with one concrete example, such as real-looking notes and a search that finds one.

Write final copy: what the app does for the reader, details that make it believable, and one clear call to action. Do not invent user numbers, testimonials, logos, prices or features the project contradicts. Avoid the generic look: purple gradients, floating blobs, a row of three identical feature cards.

Use the `frontend-design` skill if it is available. In any case: works at phone width without horizontal scrolling, visible focus, readable contrast, and reduced motion respected.

## Finish

Run the project's formatter, type check, tests and build. Look at all five pages at phone and desktop width, headless or in the host's preview, and click through the switcher on each. Fix what you see.

Report the idea behind each route in one line, the files, and the checks with results, including what you could not look at.
