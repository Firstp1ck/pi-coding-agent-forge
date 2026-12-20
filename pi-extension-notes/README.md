# Notes for Pi and OMP

Keep small local notes and optionally include rule notes in your assistant's instructions.

## What you can do

- Create, read, update and delete Markdown notes.
- Find notes with part of a title or slug, the filename without `.md`.
- Write longer notes in your configured text editor.
- Enable rule notes explicitly when you want them included in prompts.

## Install

In Pi:

```bash
pi install npm:@firstpick/pi-extension-notes
```

In OMP 19.2.1, link a local package checkout and keep that checkout available:

```bash
omp plugin link /absolute/path/to/pi-extension-notes
```

Start a fresh session after installation or linking. The package requires `@firstpick/pi-utils` 0.3.3 or newer. Version 0.3.3 is not yet published, so fresh registry installation of this release is unverified and publication must wait for that dependency.

## How to use it

Save a short note with `/note Backup plan :: Compare local backup drives`, then read it with `/note-read backup`.

- `/note` opens `$VISUAL` or `$EDITOR` for a new note.
- `/note-list` lists your saved notes, newest first.
- `/note-update` lets you choose a title change or a content edit.
- `/note-delete` lets you select a note and confirm deletion.
- `/note-status` shows storage and rule settings.
- `/notes-rules` turns rule prompt inclusion on or off.

## Before you start

Pi and OMP deliberately share the same default notes directory, `~/.pi/agent/memory/notes`, and Pi's global `.env` for the rule setting. Use `PI_NOTES_DIR` to choose a separate notes folder. It does not isolate the rule setting.

Rule inclusion is off by default. A title or content beginning with `rule`, ignoring case, classifies a note as a rule. Enable inclusion only for notes you trust. Included content is sent to the selected model provider; ordinary notes are not automatically included. This supplies instructions and does not guarantee that a model follows them.

Removing or emptying a rule file outside the host can leave its cached text in later prompts during the same session. Turn rule inclusion off or restart after external changes. Turning it off does not remove text already in conversation history.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, configuration, compatibility, security and troubleshooting information.

## Related packages

[Troubleshooting history](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-package-learnings/README.md) · [Agent memory skills](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-package-prompts-agent-memory/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
