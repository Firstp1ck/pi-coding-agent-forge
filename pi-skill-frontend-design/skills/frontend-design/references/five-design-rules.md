# Five design rules: application and sources

[Back to the skill](../SKILL.md)

Use during a new visual direction or substantial redesign. The actionable instructions live in the main skill; this reference explains the source mapping and where the adaptation must stop. Existing brand, accessibility, behavior, and explicit scope requirements take precedence over these heuristics.

## Source and evidence limits

Inspiration: Nate Herk, [I Studied 10,000 AI Websites... Here's what I learned](https://www.youtube.com/watch?v=mImbbszCjCI), published November 9, 2026.

On November 28, 2026, the original watch-page metadata confirmed the title, author, and chapter times. Direct caption and transcript retrieval failed. The initial adaptation was cross-checked against the [Muzzdang written summary](https://muzzdang.com/2026/11/11/i-studied-10-000-ai-websites-here-s-what-i-learned/) and [PostSingularity Institute synopsis](https://postsingularityinstitute.org/en/syntheses/UC2ojq-nuP8ceeHqiroeKhBA_mImbbszCjCI/).

Later that day, the original YouTube URL was supplied as video input to Gemini `gemini-3.6-flash`. The successful response identified all five patterns and explained their guidelines and qualifications. This revision incorporates that video analysis, rather than relying only on the written summaries. It remains model-generated analysis, not a recovered verbatim transcript or independent human verification. The guidance below is paraphrased, not quoted.

Chapter links use the original watch-page metadata. Gemini's approximate timestamps differ by a few seconds for some sections, so the links locate the relevant section rather than an exact utterance.

| Pattern | Video chapter | Takeaway from the video analysis |
| --- | --- | --- |
| Mirror test | [00:24](https://www.youtube.com/watch?v=mImbbszCjCI&t=24s) | Reflect the visitor's problem. The first screen answers who it is for, what outcome they get, and what to do next, with one clear primary action. |
| Highlighter rule | [02:36](https://www.youtube.com/watch?v=mImbbszCjCI&t=156s), [03:28](https://www.youtube.com/watch?v=mImbbszCjCI&t=208s) | Concentrate one brand accent on priority clicks. The suggested 60-30-10 balance separates canvas, structural elements, and action emphasis. |
| Front, middle, back | [04:19](https://www.youtube.com/watch?v=mImbbszCjCI&t=259s), [05:33](https://www.youtube.com/watch?v=mImbbszCjCI&t=333s) | Stage the background, core content, and foreground action. Suggested techniques are adding background context, breaking a section edge with overlap, and lifting the important action with a subtle shadow. |
| Motion with a job | [06:51](https://www.youtube.com/watch?v=mImbbszCjCI&t=411s), [08:15](https://www.youtube.com/watch?v=mImbbszCjCI&t=495s) | Show the product, guide attention, or demonstrate an outcome. Keep one focal movement per screen, make essential words readable immediately, and provide a reduced-motion or off path. |
| Free sample | [09:09](https://www.youtube.com/watch?v=mImbbszCjCI&t=549s) | Offer useful value before asking for contact details or a sales commitment. Examples include quizzes, estimators, and visualizers; keep them short and easy to complete. |

These are design heuristics from a commercial tutorial. This adaptation does not verify the claimed sample of websites, case-study conversion figures, psychological explanations, or sale prices. It does not require the promoted tools or another skill.

## Applying the rules without copying a template

The following examples and boundaries are this skill's interpretation, not additional claims about the video's exact wording. In particular, 60-30-10 is not a measured color quota; semantic colors remain available, visible depth is required in the primary composition while its technique depends on the interface, motion can contribute to character and continued interaction as well as functional feedback, and the free-sample idea does not authorize a new feature or a change to an existing contact gate.

The motion guidance was broadened after work on the interactive design workbench and direct user feedback. Use appropriate animation with intent and creative judgment across the experience, including continued use. The video's suggested jobs and focal-movement heuristic are inspiration, not an exhaustive list or animation quota. The workbench's particular effects, distances, timings and shapes are examples, not a recipe for other sites. Match the energy to the product: entertainment can be expressive and appropriately flashy, while task-focused tools may be restrained. Preserve readability, task access, reduced motion and appropriate control over persistent movement.

- **A service landing page:** Replace an abstract provider slogan with the audience's concrete problem and the available service. The first action should describe the actual next step. A stronger headline does not authorize inventing guarantees, testimonials, or delivery times.
- **A laboratory dashboard:** Keep the current sample or review task first. Use accent for the primary action while preserving separate result and alert colors. The highlighter heuristic does not justify suppressing a warning, recoloring every chart series, or adding a marketing hero.
- **A booking page:** Separate page context, booking details, and the commitment action with spacing and surfaces. Make those planes visible through the composition rather than relying on a flat row of cards. On mobile, adapt the depth without covering the price or reversing the reading order.
- **A product explanation:** Appropriate motion can express the product and make exploration feel engaging. Choose its form and intensity for the content and audience, while keeping the explanation and next action immediately available and preserving their meaning when motion is reduced.
- **A cost estimator:** A useful sample needs an actual customer question and authoritative inputs. Ask only for the inputs required for its result, and show useful value before a contact request where product requirements allow. Use supplied pricing rules and explain uncertainty. If those rules are missing, propose the concept or label an illustrative demo; do not invent a quote, collect leads, or persist entered details without scope and policy decisions. A static information page may need no interactive sample.

## What changed from the existing skill

The existing subject-first workflow and copy guidance now include an explicit first-screen comprehension check with one primary action. Palette planning assigns emphasis roles. Layout planning requires visible front/middle/back separation and leaves the technique to the subject and task. Motion is guided by context, intent and creative judgment rather than prescribed effects or counts, and cannot delay reading or task access. An interactive sample must offer a useful result with minimal completion effort, and remains conditional on product scope rather than a new feature requirement for every page.

Evaluate these changes through real design tasks and observed behavior. Text validation establishes that the instructions and reference are delivered, not that a model will follow them or improve conversion.
