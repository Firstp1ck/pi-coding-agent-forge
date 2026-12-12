# Challenge the proposal

Try to disprove the most consequential choice before recommending it. Scale the checks to the risk.

- Remove a boundary, queue or abstraction. Which required guarantee breaks, or what knowledge spreads to callers? Simplify if nothing important is lost.
- Walk a likely change grounded in the brief. Name the modules, consumers and stored data affected. If several parts must change for one rule, reconsider who owns it. When the design must support repeated changes by maintainers or agents, [check how the next change could bypass the rule](next-change.md) during this walkthrough.
- Replay the hardest workflow with a failure at the point where an effect becomes irreversible. Check authority, invalid states, interruption, safe retry and what the next reader sees. Verify the expected outcome against an independent requirement or example.
- Ask what would make the design too slow, expensive or difficult to recover. Trace relevant remote calls and resource limits. Identify the costly decisions to reverse.

For unresolved risks, specify the smallest check that could change the recommendation, the expected observation and what to do if it fails. Separate logic that can be checked directly from guarantees that need real storage, transport, hardware or deployment conditions. A diagram or a substitute cannot establish those guarantees.

For example, if a device must operate offline for a shift, exercise a representative shift's workload disconnected, restart midway, reconnect and compare the final records with the expected set. If the workload or conflict policy is unknown, identify who can supply it before claiming the design meets the requirement.
