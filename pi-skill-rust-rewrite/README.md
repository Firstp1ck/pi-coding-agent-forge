# Rewrite in Rust

Assess and carry out Rust migrations with explicit compatibility requirements, your decisions recorded once, and evidence from the original implementation.

## Helpful when

- You want to know whether a Rust rewrite is worthwhile before committing to it.
- You need to replace a module incrementally while the rest of the application keeps working.
- You are porting a bounded codebase or a whole application and need behavior, ownership, and safety checked separately.

## What to share with Pi

- The repository, source revision, and module or application you want to migrate
- Required interfaces, supported platforms, and behavior that must stay compatible
- Available tests, source-language and Rust toolchains, and time, cost, or resource limits
- Your answers to the decision list Pi presents after the assessment, or permission to use the recommended answers

## Try asking

> Assess whether we should port this C++ parser to Rust. Preserve its public API and file format, identify ownership and FFI risks, and propose a way to compare both implementations. Do not change files yet.

After installation, run `/reload` in an existing Pi session, then describe your migration. To select this skill explicitly:

```text
/skill:rewrite-in-rust Plan an incremental Rust port of this parser; do not implement it yet.
```

For implementation, specify the boundary and authorize the work explicitly, for example: "Port only the parser module, preserve the CLI output, and run the existing fixtures against both versions."

## What you’ll get

- A feasibility assessment, scale classification, and migration strategy, with recommended answers to your decisions after assessment and again after the pilot.
- A migration contract covering compatibility and ownership, plus scoped, idiomatic Rust implementation when requested.
- Verification evidence that distinguishes compilation, behavior, soundness, and remaining gaps.

The [Rust safety reference](TECHNICAL.md#rust-style-and-unsafe-code) explains how the skill redesigns source patterns that would otherwise need `unsafe`.

## Keep in mind

This is guidance for an agent, not an automatic translator or a guarantee of equivalence. A whole application is a large-scale port: expect several sessions, a dependency map and work records written into your repository, and a cost estimate you approve after the pilot before the bulk of the work starts. Implementation requests can lead to file changes and command execution. The skill keeps `unsafe` Rust to unavoidable foreign-library boundaries and benchmarked hot paths. Work from a recoverable source revision and use isolated test data; production writes, publication, and deployment need separate authorization.

## Install

```bash
pi install npm:@firstpick/pi-skill-rust-rewrite
```

The package contains the skill and its reference documents. Building or testing a port requires the target project's toolchains; the package bundles no Rust compiler or migration scripts. If you have the Grill Me extension installed, Pi can offer it to collect your decisions as a questionnaire; otherwise Pi asks in the conversation.

### OMP

With a local checkout of this package, link it into OMP:

```bash
omp plugin link /absolute/path/to/pi-skill-rust-rewrite
```

This is a user-level link that works across projects. Keep the checkout at that path and start a fresh OMP session in your target project. Ask OMP to read `skill://rewrite-in-rust`, then give it the assessment request above. You can check the installed instructions without starting a migration:

```bash
omp read skill://rewrite-in-rust
```

Linux checks with OMP 19.2.1 confirm delivery of the complete skill and all five references. They do not prove that a model follows the instructions or that a Rust migration succeeds. Outside Pi, collect decisions in the conversation; the Pi Grill Me adapter does not establish OMP questionnaire support.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for invocation, the decision rounds, records written into your project, large-scale requirements, compatibility, safety, and troubleshooting.

## Related packages

[Performance Boost](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-performance-boost/README.md) · [Specification checks](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-spec-vs-impl-checker/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
