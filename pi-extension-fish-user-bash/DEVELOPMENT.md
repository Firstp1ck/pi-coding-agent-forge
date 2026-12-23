# Development guide: Fish User Bash

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Stock OMP 19.2.1 exclusion

UserBashEventResult accepts a completed BashResult, not Pi-style execution operations with streaming and abort ownership. Native user-shell selection happens after the event and uses cfgShellPath or the process SHELL, not PI_USER_BASH_SHELL_PATH. A buffered replacement or global shell change is not equivalent to the required per-user-command override. Both retained probes exit0: the package override is ignored, while the separately configured native Fish control streams output and records double-bang execution.

The host source is tag `v19.2.1`, revision `b55cd1bb664d8ab46ddc77f2a34eb47555dbf1ac`; the stock executable SHA-256 is `e8b937f9bf023baa147bdd300ad5421af0a6ef8b1f350c47a9a93d5fca94feca`. These are retained native observations checked against unchanged host source, not new runtime executions. The repository compatibility report and [stock-host exclusion record](../dev/omp/readiness/omp-stock-host-exclusions.json) bind the supporting records.

The user authorized documenting this stock-host limitation as an unsupported inventory entry. It is not a package acceptance or a claim that every possible redesign needs a host change. This update changes documentation only; runtime files, package versions, manifests and Pi behavior remain unchanged. No private host candidate is adopted.
