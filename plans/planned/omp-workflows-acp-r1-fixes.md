# Workflows round-one corrections

Both original reviews are complete on package tree `d2a78e067da221075e04c37250d32fcfb0663517`. Parent reproduced all four introduced findings against unchanged production code and accepted them in [the disposition record](omp-workflows-acp-review-r1-disposition.json). Correct only these findings and the two recorded documentation/whitespace notes. Parent is the sole writer on canonical `feat/omp-package-readiness`; no third implementation delegate or new architecture unit is started.

## Changes

- **Astra A1:** frame telemetry as bytes through each newline before decoding JSON. A legal pipe read may split any UTF-8 code point. Keep encoded byte limits and reject incomplete trailing frames.
- **Astra A2:** budget the JSON-escaped representation, including worst-case sixfold text expansion and bounded error text/metadata. Preserve the decoded output cap, exact usage and the existing 8 MiB total-channel ceiling. Do not increase the decoded cap or drop checks.
- **Sol 1:** normalize `@` only for the stock absolute/home/drive aliases. Existing literal `@notes.txt` must remain editable without `notes.txt`; missing actual sources and outside aliases remain denied.
- **Sol 2:** reject absent `www.` grep targets before stock URL materialization. Existing in-root local paths take precedence, as stock grep specifies, and ordinary local patterns stay usable. No network request is needed to prove the guard's refusal.
- Align the `~user` sentence with the existing home-expansion containment check and remove the two introduced extra EOF blank lines. Update contributor notes for the corrected framing and path semantics.

## Verification

Keep old reviewer and parent fail-before records. Add focused regressions in the existing two test files, using the real task extension and production runner for text transport, and both policy guards for target decisions. Test multi-byte boundaries, quoted/newline/control-rich replies, exact independent usage, encoded oversize refusal, total-channel bounds, literal `@` files and URL-shaped local search names. New tests must fail on the original code. No previous assertion is weakened; Pi transport and accounting remain untouched.

Run focused checks during edits. On the final candidate, run all 27 source test files on Node22.19 and26. Pack once, verify Git bytes/modes, clean-install exact archive with published Utils0.3.3, and run those product bytes with separately supplied contributor tests on both Node versions. All commands use the host's resource limiter. Native probes are unnecessary for arbitrary stream fragmentation and JSON escaping; the final reviewers may run their bounded checks against the real boundary as needed. Do not repeat the closed 99/96 worker matrix or alter its failure disposition.

Bind the final candidate and evidence, update all100 manifest identities without promoting Workflows, then launch the original Sol/Astra round-two slots with fresh context. They verify only accepted round-one fixes, fix regressions, or demonstrable data-loss/security/default-access defects. No third review round. Acceptance and combined supported-inventory gates remain separate.
