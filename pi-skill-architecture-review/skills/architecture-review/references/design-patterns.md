# Design patterns

Judgment calls for Rust, TypeScript/React and Django. It assumes you know the patterns; it covers when they pay off and where they go wrong. Follow the project's existing choice unless it causes the problem at hand.

## Rust

| Choice | Use it when | Trap |
| --- | --- | --- |
| Newtype | Two values share a type and mixing them up is a real bug (`UserId`, `OrderId`), or a value must be valid once built | A public inner field or a blanket `From<u64>` lets invalid values in again |
| Builder | Several optional settings, or validation across fields | Required fields that fail only at `build()`. Take them in `builder(...)` |
| Typestate | A wrong order is dangerous and the state is known at compile time | A state that comes from a database or a user is known only at runtime. Use an enum there |
| Enum or `dyn Trait` | Enum when you own all variants; `dyn` when others add types or the set is open | `dyn` for two variants you own loses the exhaustive `match` |
| Generics or `dyn Trait` | Generics by default for one type per call site; `dyn` for mixed collections or to keep type parameters out of every caller | A type parameter that spreads through ten structs for one test double |
| Errors | An enum when callers react differently to each case (`thiserror` in libraries); an opaque error with context at the application edge (`anyhow` in binaries) | A public enum without `#[non_exhaustive]` makes each new variant a breaking change |

## TypeScript and React

| Choice | Use it when | Trap |
| --- | --- | --- |
| Discriminated union | A value has distinct states with different data | Parallel flags such as `isLoading` and `error` allow impossible combinations. Add a `never` check so a new state fails to compile |
| Custom hook | Several components share stateful behavior, or an effect needs a name and cleanup | A hook used once that only moves code. Calling the same hook twice does not share its state |
| Compound components | Callers arrange the parts of one widget themselves | A fixed layout. Props are simpler |
| Context | Rarely changing values that many levels need, such as theme or session | A new object as value on each render, which re-renders every consumer |
| Server data | A query cache that handles loading, staleness and invalidation | Copying it into a global store creates a second truth |

Keep state at the lowest component that needs it. For a new React project that needs global client state, prefer lightweight stores such as Zustand or Jotai over Redux unless the team already standardizes on Redux. Derive values during render instead of syncing them in an effect. Put filters, tabs and pages in the URL when a user would share or reload them.

## Django

| Choice | Use it when | Trap |
| --- | --- | --- |
| Service function | One action changes several models or has outside effects | Sending mail or queueing a job inside the transaction. Use `transaction.atomic()` for the writes and `transaction.on_commit()` for the effect |
| QuerySet or manager method | A filter carries meaning and is reused, such as `visible_to(user)` | A default manager that hides rows also hides them in the admin and in reverse relations |
| Signals | You must react to a model you do not own | `bulk_create()`, `bulk_update()` and `QuerySet.update()` send no `post_save`, so a rule kept there is skipped silently |
| Constraint in the database | A rule must hold under concurrent requests | A check in `clean()` or a serializer alone. Two requests can both pass it, and `save()` does not call `clean()` |
| Repository layer | You really must swap or isolate the storage | Wrapping the ORM one to one loses prefetching and query composition |

## Before you recommend one

Show the caller before and after. If the caller's code does not get shorter, safer or easier to test, the pattern is not worth it. Name the change that would make you reconsider.
