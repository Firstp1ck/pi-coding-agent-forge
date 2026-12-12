# Can the next maintainer change this rule safely?

Use the change already under discussion. Pick one rule whose drift would matter and say where the follow-up comes from, such as a requirement, a recurring fix or a caller. If an illustrative change helps, label it hypothetical. Keep it out of the requirements. Skip this exercise for routine local edits.

## Find the owner

For a new design or unbuilt proposal, trace the first useful operation and the follow-up through the simplest viable structure. Name who decides the rule, which state can change and which callers should stay independent of the decision. Add a boundary only if you can show what would otherwise break or spread. Leave future features unbuilt.

For existing code, trace a live caller to the decision and any writes. Look for another path using the same domain terms, stored fields or visible result. Check whether the example is still in use. Compare defaults, errors and side effects before recommending reuse. Similar code may serve rules that change independently. If two paths disagree about the same rule, identify the evidence or person who can resolve it before proposing consolidation.

## Try a shortcut that would pass

1. Give a before-and-after example based on evidence independent of the proposed implementation. Include a relevant failure, retry or compatibility case. Say what must keep working.
2. Describe a plausible shortcut that passes the obvious test. Show which example would expose it. Distinguish a demonstrated gap in an existing suite from a predicted one.
3. If ownership matters beyond the visible result, identify the smallest useful check. A compiler restriction, dependency rule or focused inspection may suffice. Name a violation it should catch, a valid alternative it should allow and what it misses. Keep the feature and its behavior checks intact.

Recommend the smallest justified change, including keeping a sound design. Point the next maintainer to the owner, the reason for the constraint and a way to verify it without this conversation. Prefer existing project evidence. Distinguish checks run from checks proposed. Stay read-only unless the user authorized implementation.

## Example: a library changes its late fee

Suppose the library charges CHF 5 starting on overdue day 3. The new terms move the fee to day 5 for new loans only. Existing loans keep their original terms. The preview and reminder both quote today's charge.

In a new design, checkout records the agreed terms. The fee calculation uses those terms. Changing the default should leave both callers and renewal eligibility alone. In an existing system, check whether the reminder computes its own fee or copies an obsolete path. Flag loans with unknown terms before suggesting how to migrate them.

Both callers could read today's default and agree on the wrong amount. After the change, check each caller on overdue day 3. An existing loan owes CHF 5 and a new loan owes CHF 0. On overdue day 5 the new loan owes CHF 5. A dependency rule could forbid the reminder from importing checkout defaults while allowing it to call the fee calculation. It would miss a copied threshold, so keep the old-loan example.
