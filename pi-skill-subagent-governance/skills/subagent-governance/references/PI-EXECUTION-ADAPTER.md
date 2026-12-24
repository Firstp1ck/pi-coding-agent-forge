# Pi Execution Adapter

Read this only in Pi. It maps the rules in `../SKILL.md` to Pi. Launch syntax, actions and context modes are documented by the installed delegation extension. If it ships a `pi-subagents` skill, read that for the mechanics.

## Launch

- Use the discovery action first, and launch only agents it reports as executable and not disabled. Do not launch from remembered names.
- Launch through the native `subagent(...)` tool, never through `bash`, nested `pi -p` calls or detached processes.
- `single`, `parallel`, `tasks`, workflow scripts and schedules all follow the same rules.
- Prefer `async: true`, so the run stays visible in the UI, and give each run a clear `phase` and `label`. For work under a plan, add the workstream ID and the path of the handoff file. Block with `subagent_wait()` only when this turn needs the result. Do not poll with sleep.
- Prefer fresh context with paths over a forked context, which inherits the whole parent history.
- Give concurrent children different output paths. While an async writer runs, do not edit its tree.

Common example role names (always confirm actual available roles via discovery first):

| Outcome | Example role |
| --- | --- |
| Find code, configuration or conventions | `scout` |
| Collect requirements and context for a task | `context-builder` |
| Design, sequence or migration plan | `planner` |
| Current external evidence | `researcher` |
| Challenge a decision or detect drift | `oracle`, also available as `advisor` |
| Implementation in assigned paths | `worker` |
| Independent review | `reviewer` |
| Anything bounded without a better role | `delegate` |

## Models

Use the user's choice, then the agent's configured model, then the local policy for that role. Check that the runtime offers it. Do not take a model name from memory or from this package. Prefer a subscription route over a paid API route for the same model, unless the user chose otherwise.

If reviewers should come from different providers and one is down or blocked, continue with an available provider in a fresh context, and report the substitution. Do not repeat a blocked provider for the sake of diversity.

## Retries and questions

- When `subagent_gate` is available, use it for read-only retries and quorums. Take `requiredSuccesses` from the user or the active workflow. Set `requireDistinctProviders: false` unless different providers are required.
- Set `retrySafety` honestly. Without a value it is `may-write`, and nothing is relaunched automatically.
- Read the structured status and artifacts, not terminal output. Prefer the recovery action over a new launch for a failed run that still exists.
- A child asks with `contact_supervisor` and waits. Use `intercom` only when that tool is missing. Answer the question yourself or ask the user. Do not return the decision to the child.
