# Keep the portable npm bundle current

When a source changes, the hand-maintained catalog can omit a new skill and copied workflows can go stale. Release preparation should discover the current inputs and flag any adapter that needs review before offering the archive for publication.

- Generate the catalog from tracked first-party skills and explicit extension adapters. Preserve existing names and exclusions.
- Check reviewed upstream fingerprints before building. Allow scoped acknowledgement after manual comparison.
- Use the existing release coordinator for archive comparison, version selection and approval. Keep targeted releases exact and leave Pi, OMP and agent sync untouched.
- Verify with disposable source changes, an isolated registry simulation, the actual archive and a read-only release plan. Do not publish.
