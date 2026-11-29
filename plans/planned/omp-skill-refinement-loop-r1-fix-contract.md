# Skill Refinement Loop: accepted same-destination fix

Astra original R1 found F1 on vendor 0.1.1, tree `d0c35644a5978130073a0f0efc323f2ba187ef0e`. Both OMP and Pi report success when the proposal output and the new skill memory file are the same path, storing the complete proposal followed by a memory entry. Parent audited both host reproductions and the 0.1.0 refusal controls. F1 is accepted under criterion 1; narrow reach does not remove the merge block.

Parent proof and the private candidate are under `/mnt/SSD_NVME_4TB/Development/Reviews/refinement-r1-fix-a3c56d4e/`. The original report is `handoffs/omp/reviews/skill-refinement-loop-astra-r1.md`. Parent owns this small fix. No implementation child is needed.

## Bounded change

Before either write, refuse equal resolved proposal and memory paths when a real write with memory enabled is requested. Name the conflicting memory path. Preserve dry-run preview, no-memory proposal writes, ordinary distinct-path creation/explicit overwrite, both document generators, schema/results/defaults, queues, protected skill/policy bytes and Pi behavior outside this defect. Do not introduce a filesystem sandbox or change symlink semantics.

Owned files are the vendor extension, its existing test, three guides and package manifest (private candidate 0.1.2), plus parent plans, ledger and ignored evidence. Keep all sibling vendors, unrelated user changes and live state untouched. The enclosing bundle R1 is currently reading the frozen old vendor. Prepare and test in private scratch; integrate only after that review settles. A vendor correction then invalidates the old enclosing source/archive identity and requires updated enclosing package evidence before acceptance; do not reuse a passing old-tree review as proof of the changed bundle.

## Verification and final review

Add a regression that fails on 0.1.1. Cover absent and existing equal destinations, relative path normalization, explicit overwrite refusing without changes, dry-run preview, and no-memory proposal-only output. Run source and clean archive checks, compare all packed members and protected bytes, and exercise actual isolated OMP/Pi refusal before either artifact or directory is created. Retain failed pack/parser/fixture attempts separately. All executable checks use `t3-build` before private allowlisted state; host probes stay in loopback-only namespaces with finite budgets and owned-process cleanup.

After the source fix is integrated and evidence is current, obtain fresh Sol and Astra bounded R2 reviews of this accepted F1, fix regressions and demonstrable data-loss/security/default-access defects only. Preserve both original R1 reports and their different verdicts. No third round. Full native compilation, registry installation with unpublished utility 0.3.3, other runtimes/platforms, live compliance and enclosing/final inventory gates remain explicit.
