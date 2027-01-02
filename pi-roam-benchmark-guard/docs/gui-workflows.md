# Benchmark Guard GUI workflows

## Workflows found

- Add a guard: open a session's settings, press New here and choose Benchmark Guard; the guard is listed there and stays after a reload.
- Find the guard by search: open New here, type part of the name and pick the result; words that match nothing list nothing.
- Get the session's ID: open the guard from the session's settings, then copy the ID beside Session ID; the reviewer profile accepts it.
- Copy the ID by keyboard: open the guard, Tab to the copy button and press Enter; the ID is copied and the button says so.
- Copy the ID without clipboard access: press the copy button, see it fail, then Tab to the ID and press Ctrl+C; the whole ID is selected and copied.
- Check the guard's owner: open an inherited guard, then follow Edit where it lives; the page names the place its ID belongs to and points to the session's own settings.
- Follow a renamed guard: rename it where it lives, read the note under its ID, then open it in the session's settings; the note fits the new name.
- Inspect a refusal: send a message whose tool call is denied, open the failed activity and expand its step; the reason is shown and nothing ran.
- Read a refusal in another language: set the browser to German, then expand a refused step; the step shows why the call was blocked.
- Recover from a missing reviewer: read the refusal, correct the reviewer profile and send again; the approved call runs.
- Disable an inherited guard: open it in the session, turn on Disable here and send a message; the call runs without a review.
- Enable it again: open Disabled here, press Enable and reopen the guard; its settings are back.
- Look as a viewer: open the shared session's settings, then the guard; the rules are readable and nothing can be changed.
- Remove a guard: open it, press Delete and confirm; the next call runs without a review, and Cancel keeps the guard.

## Workflows tested

| **Workflow** | **Evaluation** |
| --- | --- |
| Add a guard | PASS |
| Find the guard by search | PASS |
| Get the session's ID | PASS |
| Copy the ID by keyboard | FIXED |
| Copy the ID without clipboard access | FIXED |
| Check the guard's owner | FIXED |
| Follow a renamed guard | FIXED |
| Inspect a refusal | PASS |
| Read a refusal in another language | FAIL |
| Recover from a missing reviewer | PASS |
| Disable an inherited guard | PASS |
| Enable it again | PASS |
| Look as a viewer | PASS |
| Remove a guard | PASS |

## Potential workflows

None yet.
