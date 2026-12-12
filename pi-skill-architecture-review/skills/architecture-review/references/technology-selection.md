# Select technology for the architecture

Keep mandated tools and supported environments visible. If one conflicts with a requirement, explain the conflict and which decision needs confirmation. Reuse a suitable existing stack. Leave choices open when they have no bearing on the requested design.

Compare viable stacks against the same operation and constraints. Consider the following only where they affect the recommendation.

- Can the language, runtime and framework ship to the required platforms with the team's build, update and distribution process?
- Can storage, communication and background execution preserve the required transaction, ordering and recovery guarantees? Where does identity come from and who checks permissions?
- How will the team test the real integration, operate it, patch it and diagnose failures? What will local development need that production supplies?
- Which choices add ongoing cost, specialist maintenance, license restrictions or a difficult data export or replacement?

Verify decisive claims about versions, support, licensing and platform behavior against current authoritative sources when needed. State what remains unverified and how it affects the choice. If performance decides the outcome, propose a representative workload, environment and acceptance criterion. Distinguish a target from a measured result.

Recommend the smallest combination that meets the constraints. Explain the strongest alternative, its cost and the condition under which it would win. For an unresolved capability, propose a bounded experiment with a decision for each outcome.
