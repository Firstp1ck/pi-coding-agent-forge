# Technology selection

Use this to compare libraries, frameworks, databases, platforms, models or services for one concrete use. If the user gives an output format, keep the method and use that format.

## Order

1. **Decision.** Write one sentence: what is chosen, for what use, in which project, and what is used now.
2. **Must-haves.** License, platform, language, data size, hosting, budget. A candidate that fails a must-have is out, with the reason. It gets no score.
3. **Candidates.** Look in the registry of the language, in `awesome-*` lists, in the official recommendations and in what comparable projects depend on. Always include the current solution.
4. **Evidence.** Collect the same facts for each candidate, in parallel if possible. Record version and date.
5. **Comparison, then recommendation.**

## Sources per candidate

| Depth | When | Minimum distinct sources |
|---|---|---|
| Standard | Normal choice between a few options | **≥ 3**, for example official docs, registry data and one independent measurement or report |
| Deep | Hard to undo, contested, or relevant for security or law | **≥ 8**, also open issues, incidents, advisories and adoption |

Pages of one site count once. If you do not reach the minimum, write that under the candidate and in the recommendation.

## Criteria

Score on a 1–5 scale. Leave a criterion out if it does not matter here, and score `?` if you found no evidence. A guess of 3 looks like knowledge.

| Criterion | Look at |
|---|---|
| Fitness for purpose | Does it do this job, including the awkward part? |
| Maturity | Stable release, breaking changes in the last two years, production users |
| Ecosystem | Documentation, integrations, answers to real problems |
| Maintenance health | Releases, how open bugs are handled, number of active maintainers |
| Performance | A measurement close to this workload |
| API quality | Types, errors, testability, effort to learn |
| Integration | Installed versions, build, deployment, migration |
| License | Terms of this version, including paid or source-available parts |

Do not add the scores up as if each counted the same. Name the two or three criteria that decide this case. If the order changes when you weigh them a little differently, the result is a tie. Say so and let the user's preference decide.

## Comparison

One table with the criteria that decide, and the reason in each cell:

| | SQLite 3.x | PostgreSQL 17 |
|---|---|---|
| Fitness | 5, one writer is enough for a desktop app | 3, strong, but needs a server |
| Integration | 5, file inside the app folder | 2, installer and updates for the user |

## Recommendation

State the choice first, then the reason in terms of the must-haves and deciding criteria. Add what the user gives up, the cost to migrate and to leave again, the largest risk with an early sign of it, and which claim was not tested. End with what would change the choice, for example "PostgreSQL, once two people have to write at the same time".
