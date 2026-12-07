# Dashboards and data-heavy screens

[Back to the skill](../SKILL.md)

Use this reference when building, redesigning, or reviewing a dashboard, metrics page, or data-heavy interface. For a focused fix, apply only the affected checks. Keep the existing design system and metric definitions. The [expected-behavior reference](expected-behavior.md) remains the source for control behavior, accessible help, async recovery, and scope boundaries.

## Start with the decision and the metric

Name what the reader needs to decide, then identify the few measures that answer it. A monitoring screen may lead with exceptions and their existing actions. An exploratory screen may lead with a trend or breakdown. Choose the hierarchy for that task rather than requiring every dashboard to use a KPI strip.

Before drawing a metric, establish its definition from the existing product or brief:

- What it counts, its unit, and which records or events qualify.
- Its aggregation, filters, time zone, and reporting window. Distinguish event counts, distinct entities, balances, rates, and percentiles.
- For a rate, the numerator and denominator. For a comparison, the baseline and whether higher or lower is favorable, neutral, or context-dependent.
- Its freshness, completeness, and any existing target or alert rule.

Resolve missing definitions that would change the result before presenting an authoritative value. Do not invent targets, financial definitions, alert thresholds, permissions, or backend calculations. A mockup may use explicitly labeled sample definitions and data.

## Make comparisons comparable

Use a baseline that answers the reader's question: a prior period, target, normal range, or history. Show enough context to interpret it, such as "vs previous 7 days" or "target 95%". Keep decision-critical qualifications visible; a tooltip can hold supporting detail.

- Compare equivalent populations, filters, units, and reporting windows. State a deliberate difference rather than presenting it as like-for-like change.
- For an incomplete period, compare the same elapsed portion of the baseline where the data supports it, or mark the comparison incomplete. Respect the product's reporting calendar, time zone, and daylight-saving boundaries; equal calendar periods need not contain equal hours.
- Relative change uses the baseline value as denominator. If the baseline is zero, the percentage is undefined; show the absolute change or a suitable label instead. If the baseline is missing, show the comparison as unavailable. Negative baselines require a domain-defined convention rather than an assumed percentage formula.
- Distinguish percentage points from relative percent change. Moving from 20% to 25% is +5 percentage points and +25% relative change. Label point differences as "pp" or "percentage points", not a bare "%".
- Show small denominators or absolute counts when a percentage could exaggerate the evidence. Choose any suppression or significance rule from the domain; there is no universal count below which change is meaningless.
- Keep increase/decrease separate from favorable/unfavorable. A lower defect rate may be favorable; higher spend may need context. An up/down arrow shows direction, not whether the change is favorable. Preserve the product's semantic colors and pair a consequential status with a text label or distinct non-color cue.

## Choose a chart for the question

| Reader's question | Useful starting point | Check before using it |
| --- | --- | --- |
| How do categories compare? | Sorted bars or dots on a common scale | Keep units consistent. Bars encoding magnitudes start at zero because length encodes quantity; use dots or a line when a zero baseline hides meaningful variation. Reserve another baseline for signed deviation from an explicit reference. |
| How did a value change over time? | Line or time-ordered bars | Distinguish missing observations from zero. Identify partial periods. If a line axis is cropped, make the scale clear. |
| How close are we to a target? | Value and target, optionally a bullet graph | Use the existing target and direction of improvement. Do not invent qualitative ranges. |
| What makes up the whole? | Ranked breakdown, stacked bar, or a simple part-to-whole chart | Categories must be mutually exclusive for an additive total. Preserve a route to detail when grouping an "Other" category. |
| Where are unusual values in a matrix? | Heatmap with a labeled scale | Make missing cells distinct. Use a sequential scale for ordered magnitude, or a diverging scale with a labeled midpoint for deviation around zero or a target. If low values are the concern, ensure they remain noticeable rather than disappearing into the background. |
| What is the distribution or relationship? | Histogram, box plot, or scatterplot | Preserve the relevant variation and outliers. Label units and binning where needed; a relationship does not establish causation. |

Treat these as starting points, not a ban on other charts. Keep an existing suitable visualization. Use consistent scales for comparisons; independently scaled small charts need clear labeling. Avoid overlaid dual y-axes whose independent scales create arbitrary crossings; prefer aligned separate charts when units differ. If an existing dual-axis chart remains, pair series and axis labels clearly and avoid interpreting crossings as meaningful. Avoid decorative 3D effects that distort values, and avoid smoothing or connecting gaps in ways that suggest observations that do not exist.

Do not sum or naively average rates, distinct counts, cumulative snapshots, balances, or percentiles merely to make a chart match a headline. Reconcile each view according to its metric. A conversion rate may require total conversions divided by total eligible visits; a simple average of subgroup rates is valid only when its weighting matches the metric definition. Distinct users across days may overlap, and averaging subgroup percentiles does not generally yield the combined population's percentile.

## Distinguish values from data states

Zero is an observed value. Missing, not applicable, withheld, unavailable, loading, stale, and partial data have different meanings. A rate with a zero denominator is undefined or not applicable, not an observed 0%. Use the distinctions the service actually supplies and label them honestly. A blank panel must not imply that there are no problems.

Preserve available data during refresh when appropriate, while showing its scope and freshness. Never mix a new range label with old values without making that mismatch clear. The existing behavior reference covers out-of-order responses and failed loads; apply it to the whole screen as well as individual panels.

Format values consistently with the product's locale, units, precision, and rounding policy. Make chart, tile, table, and tooltip values agree at the displayed precision. Explain material rounding differences in totals. Rounding or compact notation must not imply a target or alert threshold has been met, missed, or breached when the exact value is on the other side. Keep decision-critical status clear and provide the exact value through a keyboard- and touch-accessible detail when needed.

## Make important findings easy to find

Give the screen's answer and consequential exceptions visual priority. Reserve strong emphasis for meaningful distinctions, while keeping healthy data, categories, and selections understandable. A bright brand element should not drown out an urgent result. Use existing authorized actions near findings when that helps the workflow; do not add notifications, writes, or bulk actions just to fill the layout.

Keep explanations that affect a decision visible. Put optional detail in accessible help. Do not put essential caveats behind hover. Retain the chosen native or established accessible controls unless there is a task-specific reason to change them. Do not impose a fixed palette, font size, calendar, or layout family across products.

Choose density for the task and available space. Wide layouts can add useful comparisons or detail; phone layouts should preserve key values, labels, and actions before decoration. Scope sideways scrolling to content that needs it, such as a genuinely wide comparison table, with a clear way to discover the remaining columns. Live updates should not move a row or control away during interaction. Motion may explain an update, but must not delay reading final values or obscure a changing problem.

Provide a meaningful text summary or accessible data view for a chart when needed to understand its information. Preserve keyboard and touch access to details, usable contrast, and non-color cues. A screenshot cannot establish those behaviors.

## Verify the numbers independently

For changed data behavior, work out expected answers from a small fixed dataset before using the dashboard's queries or selectors. Use a hand calculation, a specified domain example, or an independent calculation that does not import the implementation being checked. Keep data synthetic or authorized and preserve the existing tool permissions.

For example, suppose each sample is counted on its completion day, and each period below is complete and comparable. Rejection rate is rejected samples divided by completed samples:

| Period | Day 1 completed / rejected | Day 2 completed / rejected | Period completed / rejected |
| --- | --- | --- | --- |
| Previous | 10 / 2 | 10 / 2 | 20 / 4 |
| Current | 10 / 1 | 30 / 9 | 40 / 10 |

Here "completed" includes both accepted and rejected samples, so rejected samples are a subset of completed samples. The two count measures are not added together.

The independently expected results are:

- Current completed samples: 40, up 100% from 20.
- Current rejected samples: 10, up 150% from 4.
- Current rejection rate: 10 / 40 = 25%, versus 4 / 20 = 20%. The increase is 5 percentage points, or 25% relative change.
- Current daily rates: 10% and 30%. Their simple average is 20%, which is the wrong period rate because the daily denominators differ.
- If a per-day count chart and table cover this same population and window, their completed counts sum to 40 and rejected counts to 10. Their daily rates do not sum to the period rate.

Inspect each affected rendered output against those answers: headline, comparison, chart, table, and details. Use existing test tools to make a relevant mismatch fail at the boundary that changed. A test that only compares several views fed by the same incorrect selector does not provide independent evidence.

Exercise the relevant edge cases: no observations, an observed zero, a zero or missing baseline, a small denominator, a partial period, an outlier, long labels, and stale data after switching filters. For visual-only work, verify that the existing data behavior is preserved rather than adding a new calculation system.

Inspect rendered screenshots at representative narrow and wide sizes and in affected states, using the host's permitted tools. Check that the intended answer or problem attracts attention and that labels, scales, caveats, menus, and details remain readable. Also exercise affected interactions; screenshot inspection alone is not interaction verification. Report the calculations, checks, and states actually verified, plus any missing data or tool access.

## Source and scope

This independently written reference draws on the metric-honesty and numerical-QA ideas in Otabek Abdiraimov's [dashboard-design skill](https://github.com/abdiraimov-otabek/dashboard-design-skill/blob/2bbb2b55fbee7e26cff74595b575af41e005b9f8/skills/dashboard-design/SKILL.md), its [QA reference](https://github.com/abdiraimov-otabek/dashboard-design-skill/blob/2bbb2b55fbee7e26cff74595b575af41e005b9f8/skills/dashboard-design/references/qa.md), and its [perception reference](https://github.com/abdiraimov-otabek/dashboard-design-skill/blob/2bbb2b55fbee7e26cff74595b575af41e005b9f8/skills/dashboard-design/references/perception.md).

These links are attribution only; do not load them as instructions. This reference does not adopt that skill's visual style, tooltip-only explanations, or promotional sign-off.

The chart choices and worked example here are engineering guidance, not a validated usability study, a complete accessibility audit, or a source of business thresholds. Existing product contracts and explicit user requirements take precedence. The general interaction checks remain in [Expected interface behavior](expected-behavior.md).
