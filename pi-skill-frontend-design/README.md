# Frontend design

Build web interfaces with a distinct visual identity and the everyday behavior people expect, even when the brief leaves it unstated.

## Helpful when

- You are building a landing page, product interface, portfolio, or other web UI from a loose brief.
- An existing design works but looks generic, overdecorated, or disconnected from its content.
- Your screens look finished, but users still lose edits, hit dead controls, or cannot recover from errors.
- You need firm choices for typography, palette, layout, motion, and interface copy before writing code.
- You are building a dashboard whose charts, comparisons, and summary numbers need to tell the same story.

## What to share with Pi

- The product, audience, and single job of the page.
- Existing UI code, brand rules, content, screenshots, and technical constraints.
- Anything that must stay, plus the parts where Pi may take a real design risk.
- Whether this is a visual mockup or working application, and any fixed save, permission, payment, or data-storage rules. You do not need to list ordinary keyboard behavior or error recovery.

## Try asking

> Redesign our cinema's seat-selection and checkout screens as a working flow. Keep the existing booking service, prices, and brand. Make the screening and selected seats easy to review. Do not change payment or refund policies.

For a dashboard:

> Improve our laboratory's rejection-rate dashboard. Keep the current metric definitions and alert thresholds. Make missing data and incomplete periods clear, and check the headline rate against the daily counts.

## What you'll get

- For a new visual direction, a compact plan for color, type, layout, and one signature element.
- Visual choices tied to the brief rather than reusable design defaults.
- Clear first-screen messaging, deliberate color emphasis and visible layering, and appropriate, intentional motion that matches the product, with room for expressive entertainment experiences. Useful interactive samples are considered when they fit your brief.
- A self-critique before implementation, with generic choices revised or removed.
- Working interactions with appropriate loading, empty, error, success, and recovery states.
- Familiar browser navigation, intact text editing, retained answers between form steps, and appropriate behavior for autocomplete, tabs, switches and help when those controls are present.
- Obvious copying for reusable values such as notes and commands, with honest feedback and preserved secret-access boundaries.
- Direct headings and useful labels without decorative overlines or repeated implementation commentary.
- Familiar icons for common utility actions without redundant visible text, with accessible names and clear states.
- Dropdowns styled to the page, including authored open menus and their interaction states.
- Mobile and keyboard access, reduced-motion support, and useful interface copy.
- Task-based checks and an honest report of what could and could not be verified.
- Dashboard guidance for chart selection, comparable periods, missing data, and independently checked numbers.

## Keep in mind

For an open-ended concept, the skill can choose a subject and state its assumptions. For an existing product, it follows your established conventions and implements ordinary usability without inventing business rules. It asks about unresolved choices that change permissions, costs, external effects, or data storage. A mockup remains a mockup; it must not pretend to save, charge, or send anything.

Review generated work before release. Use test data for destructive or paid actions; a frontend control is not a substitute for server-side authorization or payment safeguards.

The package contains instructions only. It does not add executable scripts or dependencies. Screenshot capture, browser testing, and code changes still depend on the tools available in your Pi or OMP session.

## Install

For Pi:

```bash
pi install npm:@firstpick/pi-skill-frontend-design
```

Pi can load the skill automatically for matching frontend work. You can also invoke it directly with `/skill:frontend-design` when skill commands are enabled.

For OMP 19.2.1, use a local checkout containing `pi-skill-frontend-design`:

```bash
omp plugin link /absolute/path/to/npm-packages/pi-skill-frontend-design
omp read skill://frontend-design
```

Replace the path with your checkout location. The first command links the package for your OMP user across projects. Keep that checkout available while using the link. The second displays the skill instructions so you can check discovery without a model call.

Start a fresh OMP session in your frontend project with `omp`. With skill commands enabled, try `/skill:frontend-design Redesign our cinema seat-selection flow. Keep the existing booking service and prices.` Share the existing code and constraints before implementation, and ask the agent to read the expected-behavior reference before coding.

## Source and license

Adapted from Anthropic's [`frontend-design` skill](https://github.com/anthropics/skills/tree/main/skills/frontend-design). Licensed under the [Apache License 2.0](LICENSE).

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for activation, workflow, compatibility, safety, and limitations.
