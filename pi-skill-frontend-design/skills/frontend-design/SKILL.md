---
name: frontend-design
description: Use when designing, building, redesigning or fixing a web interface. Gives new pages a visual direction of their own and makes controls, errors, keyboard use and mobile work without being asked, while leaving product decisions to the user.
license: Apache-2.0
compatibility: Portable Agent Skills skill. No scripts, assets, or runtime dependencies.
---

# Frontend design

The result is a page a person can use to finish their task, that looks made for this product. Two failures are common: a page that could belong to any company, and a good-looking page where half the controls do nothing.

## Choose the size of the job

| Request | Do | Leave alone |
| --- | --- | --- |
| Fix or change something in an existing product | Reuse its components, colors, type and patterns. Match the nearest existing screen | No new palette, no redesign, no "while I was here" |
| New screen in an existing product | The same, plus the states and flows of the new task | Its established look |
| New page or a requested redesign | Set a visual direction first, then build | Business rules, prices, claims |
| Mockup or visual study | The look. Label what is simulated | Real behavior; list the gaps |

Read the existing interface, routes, data access and tests first. Name who uses the page and the one thing they came to do.

Write each file as soon as you decide its content, then run or check it, rather than preparing the whole change before the first edit. That way an interrupted run leaves usable work.

## Build what the feature implies

A brief never lists everything. Sort what it leaves out:

- **Just do it:** labels, keyboard access, visible focus, small screens, reduced motion, honest feedback.
- **Do it because the feature is there:** a form keeps its input after a failed save, a search ignores a late answer to an older query, a dialog returns focus when it closes, a list tells "nothing here" apart from "could not load".
- **Ask first:** anything that changes business rules, permissions, prices, retention, or adds features such as autosave, accounts, offline use or bulk actions.

When you build or change a control, read the matching rows in [expected behavior](references/expected-behavior.md). It also covers details that often go wrong, such as tabs, comboboxes, IME input and uploads. For metrics, charts or data tables, read [dashboards](references/dashboards.md) before you design or change a number.

Rules that get broken most:

- **Every visible control works or says why it cannot.** No dead buttons, `#` links or invented numbers, quotes and logos.
- **Never fake a result.** Show "Saved" only after the service confirmed it. Label a mock as a mock in the interface.
- **Unknown is not failed.** If the connection drops after a payment, booking or message was sent, check the outcome before you offer a retry. Closing a dialog does not cancel the request.
- **The frontend cannot guarantee it.** A disabled button does not prevent duplicates, and a hidden one is not permission. Report the missing backend part.

Defaults of this skill, unless the project does it differently:

- Style dropdowns completely: trigger, open menu, options and their states, in every theme. A styled trigger over a browser-default menu is unfinished. Say so where the platform owns the picker.
- Theme, pause, close and back-to-top are icon buttons with an accessible name and no visible text. Use words when the meaning or consequence is unclear.
- Give text meant for reuse, such as commands and IDs, a copy action. Copy the exact value and confirm only after the clipboard write succeeded.
- A click on the backdrop closes a dialog, but a drag that started inside does not. Protect unsaved edits.

## Give a new page its own direction

Skip this section for changes to an existing look.

Start from the subject: its tools, materials, language and real content. Then write a short plan before any code:

- **Message.** For a landing page, the first screen says who it is for, what they get and the one next step, in the visitor's words. For a tool, it shows the current task, not a slogan.
- **Color.** Four to six named values with a job each. One accent, kept for the main action. Keep error, warning and success colors separate from it.
- **Type.** A display and a body face chosen for this subject, and a clear scale.
- **Layout.** One sentence per section. In a page that presents something, let background, content and one foreground element visibly overlap or separate. In a dense tool, use quiet surfaces and leave the data in front.
- **Signature.** The one thing people will remember, drawn from the subject. Everything else stays calmer.

Then test the plan: would it still fit if you swapped the product name? If yes, change it. These three looks are what models produce by reflex, so use them only when the brief asks:

1. Cream background near `#F4F1EA`, high-contrast serif, terracotta accent.
2. Near-black with one acid-green or vermilion accent.
3. Newspaper layout with hairlines, square corners and dense columns.

The same goes for a gradient headline above three equal icon cards, a row of large statistics, a tiny all-caps label over each heading, and `01 / 02 / 03` on things that have no order.

Example for a repair shop for mechanical watches:

> Weak: dark background, gold accent, "Timeless craftsmanship, redefined", three cards with icons.
> Better: white bench-mat ground with its printed grid, blued-steel blue only on "Send us your watch". The hero is one movement laid out in parts with the worn ones marked and priced. Headline: "Your watch stops overnight. Here is what that usually costs."

The prices in it must come from the shop. If you do not have them, leave a marked gap and ask.

Use motion where it explains or suits the subject, more for entertainment and less for a work tool. Text is readable at once, and nothing depends on the movement. [Five design rules](references/five-design-rules.md) has examples for service pages, booking, dashboards and estimators.

## Write the words as part of the design

Use the names people know, not internal ones, with plain verbs and sentence case unless the product differs. A button says what happens ("Publish"), and the message afterwards uses the same word ("Published"). An error says what went wrong and what to do, without apologizing. An empty state offers the next step. Keep the product's language and form of address. Do not explain the design on the page.

## Check it by using it

Write one line per main task before you code: start, action, visible result, and what happens on failure. Then, in the rendered page:

1. Do each task, and make it fail once: rejected save, slow or late response, empty data. Reload to see whether it was really saved.
2. Try every visible control in the parts you touched, including menus, close buttons and secondary links.
3. Repeat the main task with the keyboard only.
4. Look at screenshots at about 1280 and 375 pixels, in each theme, with long text. Look for clipped or overlapping content and sideways scrolling.
5. Check reduced motion, and Back when the page keeps state in the URL.

Fix broken controls before polish. Use test data, and never trigger real payments, messages or deletions.

Report what you exercised, what you assumed and what you could not run. A build, a code reading or a screenshot shows that the page renders, not that it works.

## Modification notice

Adapted from Anthropic's frontend-design skill under Apache 2.0. This file has been modified. Firstpick's version adds expected interaction behavior, scope boundaries, visual and copy guidance, application examples and task-based verification.
