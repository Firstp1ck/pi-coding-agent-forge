# Technical reference: Loop Guard for Pi

Advanced user settings, compatibility, limits, privacy, and troubleshooting information.

[Back to README](README.md) · [Development guide](DEVELOPMENT.md)

## Requirements

- Pi 1.11.0 was checked. Node.js 22.19.0 or later is required.
- The guard works in the terminal, in print mode and in JSON mode. OMP is not supported.

## Choose which models are watched

Set these variables in the environment that starts Pi. They are read again for every reply.

| Setting | Effect |
| --- | --- |
| Nothing set | Watches the providers `lmstudio`, `ollama`, `llama.cpp` and `llm-gateway`, and every model whose server address is `localhost`, `127.x.x.x` or `[::1]` |
| `PI_LOCAL_MODEL_PROVIDERS=lmstudio,vllm` | Watches exactly these providers and ignores the server address |
| `PI_LOCAL_MODEL_PROVIDERS=` (empty) | Watches no model |
| `PI_LOOP_GUARD=off` | Turns the guard off, whatever the other setting says |
| `PI_LOOP_GUARD=all` | Watches every model, including hosted ones |

A provider name must match the part before the slash in your model selection, such as `lmstudio` in `lmstudio/qwen3-coder`. With a virtual model, the model that really answers counts.

[Conditional System Prompts](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-conditional-system-prompts/TECHNICAL.md) uses `PI_LOCAL_MODEL_PROVIDERS` too, so one list covers both packages.

## What counts as a loop

The guard steps in when at least 80% of the last 400 or so words are the third copy, or a later one, of text from the same reply. A model that reads the same list twice is left alone. So are long tables and lists whose rows differ.

Small changes between the copies do not hide a loop. Reasoning and answer are checked separately, and each reply starts from zero.

## What happens then

1. Pi stops the reply. It stays visible in the chat with the note "Operation aborted", but it is not sent to the model again.
2. The guard sends the model its own text without the repeated lines, cut to the last 6,000 characters, and asks for the next concrete step.
3. If the new attempt loops as well, this happens again, up to three times in a row. After that the task stops with a message. Your next prompt starts with three new attempts.

## Limits

- Text inside a tool call, such as the content of a file being written, is not watched.
- A model that calls the same tool again and again is not stopped. [Small Model Reliability](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-small-modal-reliability/TECHNICAL.md) has a limit for repeated actions.
- Some models leave a loop by themselves after a while. The guard does not wait for that.
- If you ask for text that repeats on purpose, such as 100 identical lines, the guard stops it. Ask for a script that writes the text, or start Pi with `PI_LOOP_GUARD=off`.
- Goals saved with [Todo Progress](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-todo-progress/TECHNICAL.md) pause after any stopped reply, so also after this one. A reply that reaches the reply limit pauses them as well. Resume with `/goal-resume`.

## Privacy

The guard works inside Pi. It opens no connection, writes no files and collects no data. The notes go to the model you already use and are saved in the Pi session like any other message.

## Troubleshooting

- **The model loops and nothing happens:** check the provider name in your model selection. If it is not in the table above and the server runs on another machine, add it to `PI_LOCAL_MODEL_PROVIDERS` together with your other local providers.
- **A useful reply was stopped:** expand the notice with `Ctrl+O` to see which text was kept. Turn the guard off with `PI_LOOP_GUARD=off` for that session, and report the example.
- **The task stops after three attempts:** the model cannot get past this point. Give it the missing fact, ask for a smaller step, or use another model.

## Remove it

```bash
pi remove npm:@firstpick/pi-extension-loop-guard
```

The guard leaves no settings behind.
