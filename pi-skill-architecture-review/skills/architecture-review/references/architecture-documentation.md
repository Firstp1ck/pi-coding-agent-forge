# Communicate the design

Choose the smallest explanation that lets the reader act. Keep it in the response unless saving is requested or required by an authorized workflow. Reuse existing project records and terms.

| Reader's question | Useful detail |
| --- | --- |
| Who interacts with the system? | A context sketch with users, external systems and trust boundaries. |
| What owns each rule? | A component map with permitted dependencies, data owners and process or deployment boundaries. Label what arrows mean. |
| What happens during a request? | A sequence showing the caller, checks, commit point, external effects and what happens on failure. |
| What persists? | A data model with identities, relationships, invariants and write permissions. |
| Where should implementation start? | A proposed module or directory layout with responsibilities, a representative interface and the first end-to-end check. |

Label existing and proposed elements. Keep diagrams consistent with the written contracts, especially across transaction and authorization boundaries. A short example can replace a diagram when it answers the question more directly.

Suggest an architecture decision record for a surprising or hard-to-reverse choice with a real trade-off. Capture the constraint, options, rationale, consequences and evidence that would reopen the decision. Keep proposals distinct from accepted decisions. Record what remains uncertain, the next validation step and what can wait.
