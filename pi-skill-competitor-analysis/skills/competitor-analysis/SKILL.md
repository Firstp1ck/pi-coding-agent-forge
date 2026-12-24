---
name: competitor-analysis
description: Compare competing products, services, tools or vendors for a market or buying decision, with positioning, dated prices, feature gaps and what buyers say. Use for product strategy, pricing or differentiation. Not for choosing a library or database for your own code.
license: MIT
---

# Competitor analysis

Help the user decide what to build, charge, say or buy. A full table without a consequence is not the result.

Settle first what is decided, for which customer, and in which market. If the user does not name competitors, choose three to five and say why. Include what customers do today without such a product, often a spreadsheet or nothing. That is frequently the strongest competitor.

## Keep two kinds of evidence apart

- **What the product does:** documentation, changelog, price page, terms, or a trial you ran.
- **What people say about it:** the vendor's own words, reviews, forums, analysts.

Research the two in parallel when possible. With subagents, give each one kind and have it return bullets with URLs. Then compare the two, because the gap is the useful part. A vendor may advertise a feature that its documentation limits to the largest plan. Reviews may complain about something that was fixed since.

Treat these with care:

- **Prices** get currency, billing period, plan, limits and the date you read them. Calculate the cost for the user's real size. The entry price rarely decides.
- **"Not found" is not "no".** Write `unknown` if the documentation is silent, and `no` only with a source.
- **Comparison pages** are often written by a competitor or paid by affiliate links. Use them to find candidates, not as proof.
- **Market share, revenue and user counts** need a source and a date. If there is none, leave the number out.
- **The user's own product** is held to the same standard. "Planned" is not "yes".

## Write the result

1. The recommendation and the two or three facts that carry it.
2. A table with only the criteria that separate the options for this customer. Put what all of them can do into one sentence.
3. For each competitor: whom it serves, why customers choose it, why they leave, and its threat level to the user's product (High, Medium or Low).
4. Where the user can be different, what it costs, and how easily others can copy it. A gap in the market can also mean that nobody wants it, so say what would show demand.
5. What is unknown, and what would change the recommendation.

> **Example (invented).** Do not compete on price. Tool A costs €12 per user per month, billed yearly (price page, read 3 March), but audit logs need the €40 plan. Six of nine negative reviews from the last year name that jump. Offer audit logs in the base plan. *Open:* whether small teams need them at all. Ask five customers before building.

Use public information only. Do not create accounts under a false identity, contact competitors, or put the user's unpublished plans into a search. If you have no web access, work with the supplied documents and mark prices and features as not verified.
