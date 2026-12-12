# Choose a structure

Start with the simplest arrangement that can meet the constraints. Compare a materially different alternative for consequential decisions using the same workflow, failure and likely change. A style name alone leaves important decisions open.

| Decision | Simpler starting point | What could justify more complexity |
| --- | --- | --- |
| Where does work run? | One process on the device | Shared authority, centrally managed secrets or collaboration may need a server. Explain what still works when disconnected. |
| How is code organized? | Functions and modules grouped by responsibility | Separate domain modules in one deployable application when rules change independently. Use layers for a clear dependency direction, or ports and adapters when several entry points or transports need the same policy. |
| When does the caller get a result? | A direct call with a definite outcome | Long work or independent subscribers may justify jobs or events. Identify who records acceptance, handles duplicate delivery and exposes completion or failure. |
| What deploys independently? | One release and one operational owner | Independent scaling, isolation or release schedules may justify a service. Include the cost of remote failures, coordination, monitoring and compatible upgrades. |

These choices can coexist. For example, a client and server can share one release while the server keeps independent domain modules. Draw process boundaries separately from module boundaries.

Reject any option that violates a hard requirement. For the remaining options, show which responsibility moves, what each caller must know and what becomes harder to operate or change. Name an observable reason to revisit the choice. Avoid speculative extension points for a future split.
