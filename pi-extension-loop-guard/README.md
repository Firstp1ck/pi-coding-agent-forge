# Loop Guard for Pi

Stops a local model that repeats itself and lets it finish the task from what it had already worked out.

Local models sometimes write the same paragraph again and again until they reach their reply limit. You wait several minutes and get no answer. Loop Guard notices the repetition while the reply is still being written.

## What you can do

- Stop a reply once it has repeated the same text for a few hundred words, in the visible answer or in the reasoning.
- Continue the same task automatically with the model's own notes, without the repeats.
- See one line in the chat whenever it steps in, and open it to read the notes.
- Leave Pi unattended: after three new attempts in a row that also loop, it stops the task and says so.

## Install

```bash
pi install npm:@firstpick/pi-extension-loop-guard
```

Start a new Pi session afterwards.

## How to use it

There is nothing to start and no command to learn. Pick a local model and work as usual. When the model loops, you see this:

```text
Loop guard: stopped a repeating reply and continued from its notes (1 of 3).
```

Press `Ctrl+O` to expand the line and read the notes that the model continues from. `Esc` still stops the model as usual, and the guard does not restart it.

## Before you start

The guard watches models from LM Studio, Ollama, llama.cpp and `llm-gateway`, and any model server on your own computer. If your local model runs on another machine under a different provider name, add that name first. See [Choose which models are watched](TECHNICAL.md#choose-which-models-are-watched).

A saved goal from [Todo Progress](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-todo-progress/README.md) pauses when the guard steps in. The current work still continues, and `/goal-resume` resumes the goal.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for settings, limits, privacy and troubleshooting information.

## Related packages

[Conditional System Prompts](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-conditional-system-prompts/README.md) · [Small Model Reliability](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-small-modal-reliability/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
