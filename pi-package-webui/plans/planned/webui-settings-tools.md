# Agent access to saved Web UI settings

When asked to change Web UI preferences, an agent currently has no dedicated tools. It should read and patch saved preferences in a Web UI session without raw file access.

- [ ] Register the two tools in the shared Pi and OMP helper. Expose only output mode, new-session defaults and durable layout. Require interactive confirmation to switch the default model. Exclude credentials, access policy, prompt files and host configuration.
- [ ] Share HTTP validation, revision checks and locked persistence. Reject the whole patch on error. Refresh running server defaults and reconcile the layout after a save.
- [ ] Exercise the helper and server with isolated settings, including stale revisions, failed reads and privacy. Document usage, check packaging and run independent read-only review.

## Problems

None so far.
