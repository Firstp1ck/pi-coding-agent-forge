# Profiling and optimization patterns

Reference for the `performance-boost` skill. The tools and commands are suggestions for common stacks; install and adapt them for your project and platform. Profile first, optimize second.

## Profiling toolkits

### Rust

| Tool | Purpose | Command |
|---|---|---|
| `cargo bench` | Micro-benchmarks (criterion) | `cargo bench` |
| `cargo flamegraph` | CPU flamegraph visualization | `cargo flamegraph --bin <name>` |
| `perf` (Linux) | Linux perf events | `perf record --call-graph dwarf ./target/release/<bin>` |
| `valgrind --tool=callgrind` (Linux) | Instruction-level profiling | `valgrind --tool=callgrind ./target/release/<bin>` |
| `samply` (Linux / macOS / Windows) | Cross-platform sampling profiler | `samply record ./target/release/<bin>` |
| Instruments / Visual Studio Profiler | macOS / Windows native CPU & memory profiling | Time Profiler (macOS) or VS Performance Profiler (Windows) |
| `cargo bloat` | Binary size analysis | `cargo bloat --release` |
| DHAT (via valgrind on Linux, or `dhat` crate) | Heap allocation profiling | `valgrind --tool=dhat ./target/release/<bin>` |

**Quick benchmark setup with criterion:**

```rust
// benches/my_bench.rs
use criterion::{criterion_group, criterion_main, Criterion};

fn benchmark_function(c: &mut Criterion) {
    c.bench_function("descriptive name", |b| {
        b.iter(|| {
            // code to benchmark
        })
    });
}

criterion_group!(benches, benchmark_function);
criterion_main!(benches);
```

### TypeScript / React

| Tool | Purpose | How |
|---|---|---|
| React DevTools Profiler | Component render timing | Browser extension, Profiler tab |
| Lighthouse | Overall web performance | Chrome DevTools > Lighthouse |
| `console.time()` / `console.timeEnd()` | Quick timing | Wrap suspicious code |
| Bundle analyzer (`webpack-bundle-analyzer`, `rollup-plugin-visualizer`, etc.) | Bundle size analysis | Enable the project's bundler analyzer plugin via its package manager (`npm`, `pnpm`, `yarn`, or `bun`) |
| `performance.mark()` / `performance.measure()` | Web Performance API | Precise timing of code sections |
| React `<Profiler>` component | Programmatic render profiling | Wrap components in `<Profiler>` |

**Key React performance checks:**
- Unnecessary re-renders (use React DevTools "Highlight updates")
- Large component trees re-rendering from state at the top
- Missing `useMemo` / `useCallback` for expensive computations or stable references
- Bundle size — are you importing entire libraries for one function?

### Django / Python

| Tool | Purpose | Command |
|---|---|---|
| `django-debug-toolbar` | SQL queries, template timing | Add to INSTALLED_APPS |
| `cProfile` | Function-level profiling | `python -m cProfile -s cumtime manage.py <command>` |
| `py-spy` | Sampling profiler (no code changes) | `py-spy record -o profile.svg -- python manage.py runserver` |
| `silk` | Django request/response profiling | Add to middleware |
| `memory_profiler` | Line-by-line memory usage | `@profile` decorator |
| `django.db.connection.queries` | Raw SQL query log | `from django.db import connection; print(connection.queries)` |

**Key Django performance checks:**
- N+1 queries (use `django-debug-toolbar` or `assertNumQueries` in tests)
- Missing database indexes on filtered/ordered columns
- Unoptimized querysets (use `.only()`, `.defer()`, `.values()` when appropriate)
- Template rendering time (are you doing computation in templates?)

## Complexity analysis

### Big-O Quick Reference

| Complexity | Name | Example | Scale |
|---|---|---|---|
| O(1) | Constant | HashMap lookup | Handles any size |
| O(log n) | Logarithmic | Binary search | Handles billions |
| O(n) | Linear | Single pass over collection | Handles millions |
| O(n log n) | Linearithmic | Good sorting (merge, heap) | Handles millions |
| O(n^2) | Quadratic | Nested loops over same collection | Handles thousands |
| O(n^3) | Cubic | Triple nested loops | Handles hundreds |
| O(2^n) | Exponential | Brute-force subsets | Handles ~25 |

### When to Care

- **O(1) to O(n):** Almost never a problem. Don't optimize.
- **O(n log n):** Fine for most use cases. Only optimize for very hot paths.
- **O(n^2):** Watch the input size. Fine for n < 1000, problematic for n > 10000.
- **O(n^3) or worse:** Red flag. Look for algorithmic improvements first.

## Common optimization patterns

### Rust-Specific

| Pattern | When | Trade-off |
|---|---|---|
| Replace `Vec<Box<dyn Trait>>` with enum dispatch | Known, finite set of variants | Less flexible, but no heap allocation per item |
| Use `&str` instead of `String` | Function doesn't need ownership | Lifetime annotations may complicate API |
| Pre-allocate with `Vec::with_capacity()` | Known or estimated collection size | Minor memory overhead if estimate is wrong |
| Use `SmallVec` | Usually-small collections | Extra dependency, more complex type |
| Replace `clone()` with borrows | Cloning on hot paths | More lifetime management |
| Use `rayon` for data parallelism | CPU-bound work on large collections | Thread pool overhead for small collections |

### React/TypeScript-Specific

| Pattern | When | Trade-off |
|---|---|---|
| `React.memo()` | Component re-renders with same props | Extra memory for memoized result, stale risk if deps wrong |
| `useMemo` / `useCallback` | Expensive computation or stable reference needed | Complexity, memory for cache |
| Code splitting with `React.lazy()` | Large bundles, route-level splitting | Loading states, waterfall risk |
| Virtualized lists (`react-window`) | Rendering 100+ items in a list | More complex implementation |
| Debounce/throttle | Frequent events (scroll, resize, input) | Delayed response |

### Django/Python-Specific

| Pattern | When | Trade-off |
|---|---|---|
| `select_related()` | ForeignKey lookups in loops | Larger initial query, but fewer total queries |
| `prefetch_related()` | Reverse FK / M2M lookups in loops | Extra query, but bounded number of queries |
| `.values()` / `.values_list()` | Only need specific columns | Lose model instance methods |
| Database indexes | Frequently filtered/ordered columns | Slower writes, disk space |
| Caching (`django.core.cache`) | Expensive queries repeated often | Stale data risk, cache invalidation complexity |
| Bulk operations | Creating/updating many rows | Less granular error handling |

## Trade-off analysis template

When recommending an optimization, always present:

```markdown
### Optimization: [Description]

**Current:** [What's happening now, with measured performance]
**Proposed:** [What to change]

| Dimension | Before | After |
|---|---|---|
| Time complexity | O(n^2) | O(n log n) |
| Space complexity | O(1) | O(n) |
| Readability | Simple nested loop | Sort + scan requires comment |
| Maintainability | Easy to modify | Requires understanding of invariant |

**Recommendation:** [Proceed / Defer / Skip]
**Justification:** [Why this trade-off is or isn't worth it in this context]
```

## When not to optimize

- **Premature optimization.** If there's no measured performance problem, don't create complexity to solve one.
- **Micro-optimizing cold paths.** That function called once at startup? Leave it readable.
- **Optimizing without benchmarks.** "I think this is slow" is not evidence. Profile first.
- **Sacrificing correctness for speed.** Fast and wrong is worse than slow and right.
- **Cargo-culting.** "I read that HashMap is faster" — depends on the size, access pattern, and key type. Measure in your context.
