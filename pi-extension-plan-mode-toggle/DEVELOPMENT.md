# Development guide: Plan Mode Toggle

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Stock OMP 19.2.1 exclusion

On stock OMP 19.2.1, ExtensionModelQuery exposes list/current/resolve/family. The facade in extensibility/extensions/model-api.ts uses modelRegistry.getAvailable(), rather than the active session’s scopedModels. The retained compiled-host observation includes fixture/excluded despite a CLI scope allowing only fixture/allowed. No public scoped accessor equivalent to models.selectable is available. Registry or settings reconstruction would violate the model-scope requirement. The retained native CLI/settings scope reproduction and 63-assertion audit show that model enumeration does not honor the active scope. The reviewed private accessor candidate is diagnostic only; the installed host remains stock.

The host source is tag `v19.2.1`, revision `b55cd1bb664d8ab46ddc77f2a34eb47555dbf1ac`; the stock executable SHA-256 is `e8b937f9bf023baa147bdd300ad5421af0a6ef8b1f350c47a9a93d5fca94feca`. These are retained native observations checked against unchanged host source, not new runtime executions. The repository compatibility report and [stock-host exclusion record](../dev/omp/readiness/omp-stock-host-exclusions.json) bind the supporting records.

The user authorized documenting this stock-host limitation as an unsupported inventory entry. It is not a package acceptance or a claim that every possible redesign needs a host change. This update changes documentation only; runtime files, package versions, manifests and Pi behavior remain unchanged. No private host candidate is adopted.
