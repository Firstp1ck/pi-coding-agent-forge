---
name: dolt-database-version-control
description: Evaluate, set up or use Dolt or Doltgres, the SQL databases with Git-like version control - branches, merges, diffs, history, rollback, DoltHub, or a versioned MySQL replica. Also for choosing between Dolt and audit tables, CDC or temporal tables. Not for Git or ordinary MySQL/Postgres work.
license: MIT
---

# Dolt database version control

Dolt looks like MySQL plus Git, and most mistakes come from trusting one half too much: a SQL `COMMIT` is not a version, a failed merge can disappear silently, and deleted data stays in the history.

## Is it a fit?

Dolt is worth its cost when the product needs to **branch, review, merge or revert data**. If the user needs only backups, an audit log or rollback after a bad deployment, compare the simpler option first: point-in-time recovery, an audit table, or temporal tables.

Settle these before recommending it, from the project where possible:

- **Who resolves merge conflicts**, and in which interface? Without an answer, branches are a liability.
- **May the data stay forever?** Treat Dolt history as durable. A `DELETE` leaves the row in older commits, clones and remotes. Removing it means rewriting history, garbage collection, and replacing every copy. Do not import secrets or personal data without a retention plan.
- **Does every table have a stable primary key?** Without one, a diff shows only added and deleted rows, never a changed cell.
- **Do the real schema, migrations and slowest queries run on it?** Compatibility is broad, not complete. Vendor benchmarks do not answer this for one workload.

Choose the smallest role that gives the benefit:

| Role | Use when | Watch |
| --- | --- | --- |
| Dataset repository (CLI, DoltHub) | a team exchanges CSV files or dumps | keys, and who may push |
| MySQL or MariaDB stays primary, Dolt is a **versioned replica** | history is wanted without migration risk | documented as a preview; see below |
| Dolt is the application database (MySQL-compatible) | the application itself needs branches or review | compatibility, conflicts, restore test |
| Doltgres | the application needs Postgres | 1.0 since August 2026, SQL only (no Git-like CLI), few extensions; test drivers and queries |

## Traps

- **`COMMIT` only saves the working set.** `CALL DOLT_COMMIT('-A', '-m', '...')` creates the version. `-a` leaves out newly created tables. `AS OF` and `dolt_log` see only Dolt commits.
- **Merge inside a transaction.** With autocommit on, a merge with conflicts is rolled back:

  ```sql
  START TRANSACTION;
  CALL DOLT_MERGE('feature');          -- check the "conflicts" column
  SELECT * FROM dolt_conflicts;        -- then dolt_conflicts_<table>
  -- resolve the rows, then:
  CALL DOLT_COMMIT('-A', '-m', 'Merge feature');
  ```

- **`--ours` and `--theirs` discard data.** For a schema conflict they take the whole table from one side, including its rows. Show the user what would be lost.
- **The branch belongs to the session.** With a connection pool, `DOLT_CHECKOUT` can leave the next request on the wrong branch. Connect to `mydb/feature` instead.
- **Branch permissions protect only server logins.** The local `dolt` CLI bypasses them, and every user can read every branch. They do not hide data.
- **A new server has `root@localhost` without a password.** Set one before listening on another interface.
- **Undo differs.** Use `DOLT_REVERT` for a shared commit. After `DOLT_RESET('--hard')` or a deleted branch, `dolt_reflog()` can find old commits, but uncommitted changes are gone.
- **Doltgres calls the functions with `SELECT dolt_commit(...)`,** not `CALL`.

**Replica:** the source needs row-based binlog, GTID and a unique `server_id`. Replica filters are lost at a restart, table definitions pass through them, and binlog checksums are not checked. So plan a drift comparison. Do not change binlog or GTID settings on a production primary without the user's decision.

## Try it safely

Use a new directory or a local server with a copy of representative data without personal details. The trial should show the feature that justifies Dolt: change the same row on two branches, merge, resolve, and revert. Also run the application's migrations and slowest queries, and restore a backup.

Reads such as `dolt status`, `dolt diff`, `SELECT * FROM dolt_log` and `SELECT active_branch()` are safe on an existing database. `DOLT_COMMIT`, merges, `reset`, `clean`, `filter-branch`, `push` and replication changes are not checks. Run them on a database the user keeps only when they asked for that change. A push to DoltHub can make data public.

## Answer

Give the role or "do not use Dolt", the deciding reason, the main risk, and the smallest trial with its pass condition. If you recommend adoption, add the first commands or SQL and the way to migrate and to go back. End with a confidence level and what lowers it. Keep apart what was run, what the documentation says, and what is assumed. Versions, limits and hosted offers change, so check them in the [documentation index](https://docs.dolthub.com/llms.txt).

For commands, more patterns, sources and a trial checklist, read [references/dolt-guide.md](references/dolt-guide.md).
