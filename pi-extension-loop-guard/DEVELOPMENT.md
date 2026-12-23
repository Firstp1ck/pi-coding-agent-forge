# Development guide: Loop Guard for Pi

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Source layout

| File | Purpose |
| --- | --- |
| `index.ts` | Pi event handlers, continuation and the chat notice |
| `detector.ts` | `LoopDetector` for streamed text and `withoutRepeats` for the notes |
| `scope.ts` | `isGuarded`, which decides from provider, server address and environment |

## Control flow

1. `message_update` creates a new detector at every `thinking_start` and `text_start`. The provider and model come from the partial message, because `ctx.model` can be a virtual model. The server address comes from `ctx.modelRegistry`.
2. When a delta completes a loop, the handler keeps the notes and calls `ctx.abort()`.
3. `agent_settled` sends a custom message of type `loop-guard` with `triggerTurn: true`. Pi cannot start a turn earlier, and `agent_before_settle` does not run for an aborted run.
4. `event.aborted === false` means that the reply ended before the abort took effect, so nothing is continued. Older Pi versions do not send the field; there the guard continues.

Pi leaves aborted assistant messages out of later requests, so the looping text does not reach the model again.

The counter for attempts resets when a run settles without a loop. It does not reset on `agent_start` or on the guard's own message, because automatic retries and the continuation itself cause those.

## Detection

Text is split into words, and every window of 12 words is a key. A key that was seen at least twice before is a copy. The detector reports a loop when 320 of the last 400 keys are copies.

- Punctuation is removed from words, so changed formatting does not hide a loop.
- Chinese and Japanese characters count as one word each, because that text has no spaces.
- Words longer than 40 characters are cut. This finds runs such as `000…` and limits the work per delta.
- The result does not depend on how the stream is split into deltas, apart from the size of the last delta.

The thresholds were replayed against stored replies of a local 35B model and a hosted model, 2,571 runs with 7,049 text blocks. The detector reported 28 blocks, all from the local model, and none from the hosted one. The slowest block took under 20 ms in total.

## Shared setting

The default provider list and `PI_LOCAL_MODEL_PROVIDERS` match `localModelProviders()` in `pi-extension-conditional-system-prompts`. Change both together. The rule is small enough that a shared `pi-utils` export was not worth a coordinated release.

## Interaction with saved goals

`pi-extension-todo-progress` pauses a goal on every aborted run and also on the stop reason `length`. The guard does not work around that safety rule.

## Verification

```bash
npm test
npm run check
npm run smoke
npm run test:host
npm pack --dry-run
```

`npm test` needs the Pi peer dependencies. `npm run test:host` starts the installed `pi` five times with a temporary home and a fake model server on `127.0.0.1`. It checks that a loop in the reasoning and in the answer is cut short, that the next request contains the notes but not the looping reply, that print mode waits for the continued answer, that the fourth loop ends the task, and that an unlisted provider is left alone. No real model or network is used. Set `PI_BIN` to test another Pi.

Neither command proves that a real model finishes its task after a stop. Check that with a real local model after changing the detection or the text of the continuation.
