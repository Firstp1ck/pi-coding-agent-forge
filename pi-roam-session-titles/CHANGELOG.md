# Changelog

## [Unreleased]

- New sessions are titled automatically after their first prompt, using the provider the session already chats with. Names chosen by a person or an agent are kept. Regenerating and reviewing a title works as before.
- The sparkle sits on the same line as the controls beside it.
- The panel, its button and its errors are in German too, and follow a change of language.
- The panel names the model and provider that will receive the conversation’s text. If several providers offer the latest GPT Luna, it uses the one the session chats with.
- Closing the panel keeps a title request that is running and its suggestion. Opening it again shows them instead of an error, and says when there are newer messages since.

## [0.1.0]

- Added on-demand session title suggestions, a separate model preference, and preview-before-rename.
