# Rust design: ownership, redesign, unsafe, and semantics

Read the section you need when [SKILL.md](../SKILL.md) step 4 raises an ownership or `unsafe` question, or when you audit soundness in step 7.

## Ownership analysis

For difficult pointer, reference, resource, or shared-state sites, record the source location, owner, borrowers, mutation, escape points, destruction, thread use, proposed representation, evidence, and unresolved questions in the inventory.

- Distinguish unique ownership, shared ownership, bounded borrowing, true static storage, arenas, back-references, intrusive structures, and FFI handles.
- Choose Box, Vec, references, Rc, Arc, Weak, indices, arenas, or boundary wrappers from proven behavior. Arc manages shared ownership; it does not make arbitrary mutation thread-safe.
- Trace initialization, assignment, use, callbacks, and teardown across callers as necessary. Do not infer ownership solely from a destructor or field name.
- Treat self-references, pointers into sibling fields, reentrant callbacks, and asynchronous destruction as design problems. Do not solve them by inventing a lifetime or fabricating static storage.
- Keep unresolved cases explicit. Do not treat NonNull, raw pointers, leaking, or reference counting as automatic safe fallbacks.
- Validate inventory consistency. When review changes a classification, update and recheck its Rust type, evidence, affected signatures, and callers together. Do not count two objections as agreement on a replacement.
- Distinguish a real opaque foreign type from a missing Rust implementation. Preserve allocator pairing and document ownership transfer across FFI.
- Prefer the simplest representation that is proven sufficient: plain ownership and borrowing first, then indices or arenas, then `Rc`/`Arc` with `Weak`, and interior mutability (`RefCell`, `Mutex`) only where shared mutation is real. Do not add `clone()`, `Rc<RefCell<_>>`, or `'static` bounds merely to silence the borrow checker.

The inventory row format is in [RECORDS.md](RECORDS.md#inventory). An arena with typed indices, where the tree owns every node and the back-pointer needs no `unsafe`, is worked through in [EXAMPLES.md](EXAMPLES.md).

## Safe redesigns

| Source pattern that would need `unsafe` | Safe Rust redesign |
| --- | --- |
| Back-pointers, doubly linked lists, cyclic graphs | Arena plus typed indices (`Vec<Node>` and `NodeId`); generational indices when nodes are removed; `Rc` with `Weak` parent links for shared trees |
| Self-referential structs, pointers into a sibling buffer | Store offsets or ranges into the owned buffer; split owner and view types; borrow on access |
| Intrusive lists, free lists, custom object pools | `Vec`, `VecDeque`, or an existing slab/arena crate |
| Pointer arithmetic over buffers | Slices, `split_at`, `chunks_exact`, `windows`, and iterators |
| Type punning, unions, `reinterpret_cast` | `enum`s; `u32::from_le_bytes` and similar for wire formats; explicit parse and serialize steps |
| Mutable globals | A context struct, `OnceLock`/`LazyLock`, atomics, or `Mutex` |
| Shared mutable data across threads | Move ownership through channels; `Mutex`/`RwLock`; `std::thread::scope` to borrow data in worker threads |
| Uninitialized buffers for speed | `vec![0; n]`, or `Vec::with_capacity` with `extend`/`read_to_end`; measure before anything else |
| Manual reference counting | `Rc`/`Arc` with `Weak` to break cycles |

Example: try the safe version first. An upfront length check usually lets the compiler drop per-element bounds checks.

```rust
/// Dot product. The source asserts equal lengths, and so does the port.
pub fn dot(a: &[f32], b: &[f32]) -> f32 {
    assert_eq!(a.len(), b.len(), "dot: length mismatch");
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}
```

## Obligations for a permitted unsafe block

- Cover the smallest scope, with a `// SAFETY:` comment that names the invariant and why it holds for every caller.
- Sit behind a safe function whose types or checks enforce that invariant. Expose an `unsafe fn` only when callers must uphold a contract, and document it under `# Safety`.
- For FFI: keep foreign declarations in one `sys` or `ffi` module and raw pointers out of the public API. Pair each allocator with its own free. Do not add `unsafe impl Send` or `Sync` unless the foreign library documents that thread-safety.
- For a hot path: keep the safe version as a test oracle, and compare both with differential or property tests. Before allowing it, try iterators, slices that hoist bounds checks, `chunks_exact`, and a better algorithm or layout.
- Add an entry to the unsafe register. Measure again when the toolchain or nearby code changes, and remove the block when the gain is gone.

## Soundness audit

- Match every `unsafe` block, `unsafe fn`, and `unsafe impl` to an unsafe-register entry that falls under one of the two [permitted cases](../SKILL.md#unsafe-policy). Replace an unjustified block with a safe redesign rather than writing a better justification for it.
- Check safe APIs containing unsafe code for all permitted safe callers, including adversarial sequences and reentrant callbacks.
- Review lifetimes, aliasing, pointer provenance, initialization, alignment, validity, allocator pairing, layout, ownership transfer, and cleanup exactly once.
- Review unsafe Send/Sync implementations and synchronization contracts. Do not cast shared references to mutable references to bypass borrowing rules.
- Require specific safety arguments for unsafe operations. A SAFETY comment or low unsafe-block count is not proof.
- Use Miri for supported components and relevant sanitizers, fuzzing, property checks, or concurrency tooling where available and warranted. Record tool/model/configuration choices. Do not disable checks or change their configuration merely to obtain a pass; explain justified limitations.
- Use compile-fail checks when a contract should be enforced by types, such as preventing a borrowed value from escaping its owner.

Miri cannot run all foreign code. Keep native integration checks separate and report the gap.

Example check set, adapted to the tools the project actually has:

```bash
cargo fmt --all --check
cargo clippy --workspace --all-targets --all-features -- -D warnings
cargo test --workspace
cargo test --workspace --release
cargo +nightly miri test -p parser-core      # only for crates whose code Miri supports
rg -n '\bunsafe\b' crates/                   # every hit must map to an unsafe-register entry
```

## Semantic checklist

Inspect only applicable items, then encode recurring findings as rules and meaningful checks:

- Integer overflow, narrowing, signedness, division, shifts, floating conversion, NaN, and negative zero.
- Bytes versus Unicode, invalid encodings, NUL termination, platform paths, and normalization.
- Lazy versus eager evaluation, assertion side effects, and debug/release differences.
- Bounds, slice alignment and length, iteration order, zip truncation, and hash compatibility.
- Error versus panic behavior, partial results, exception propagation, rollback, and destructor order.
- Allocation failure, resource cleanup, cancellation, lock ordering, and callback reentrancy.
- Compile-time computation, macros, generated code, feature flags, and ABI layout.
- Localization and format strings: Rust format strings are compile-time, so translatable output and locale-dependent number and date formatting need a runtime formatter.
- Build-system responsibilities that the port must keep providing: install targets, documentation, scripts, feature detection.

Example: make overflow behavior explicit. Plain `+` and `*` panic in debug builds and wrap in release builds, so neither matches a contract by accident.

```rust
// C: uint32_t h = 0; for (...) h = h * 31 + c;   (unsigned wrap-around is defined)
let hash = bytes.iter().fold(0u32, |h, &c| h.wrapping_mul(31).wrapping_add(u32::from(c)));

// Python: total = sum(sizes)   (never overflows; the port reports it instead)
let total = sizes
    .iter()
    .try_fold(0u64, |acc, &size| acc.checked_add(size))
    .ok_or(SizeError::TooLarge)?;
```

Record the second case as an intentional deviation unless the contract requires arbitrary precision.

## Mappings that need evidence

- **Go:** `func Load(path string) (*Config, error)` becomes `fn load(path: &Path) -> Result<Config, LoadError>`. Goroutines with channels become `std::thread::scope` with `std::sync::mpsc`, or tasks on the async runtime the project already uses. Carry `context.Context` cancellation over as an explicit token, not by dropping it.
- **Java or C#:** a sealed class hierarchy becomes an `enum`; an interface implemented outside the module becomes a trait. A nullable field becomes `Option<T>` only after checking whether null and "absent" mean different things.
- **Python or TypeScript:** a dict with known keys becomes a struct, deserialized with `serde` if the project already uses it. When a missing key and an explicit `null` differ, model both, for example with `Option<Option<T>>` or a three-variant enum. Python's unbounded integers become `checked_*` arithmetic with an error, or a big-integer crate when the contract requires arbitrary precision.
