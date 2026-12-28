---
"loom": minor
---

Add a Pi Roam terminal client. Run `loom` in a project folder or `loom -r` to resume a session from Roam. Your first message makes the session, so opening Loom adds nothing to Roam. Tool calls show in the same boxes as in stock Pi. Mermaid diagrams in replies render as colored terminal art. It answers to stock Pi's shortcuts and reads Pi's `keybindings.json`; `/hotkeys` lists them. The footer is Pi's, with Roam's token, cost and context numbers. Messages, the editor and the pickers use your Pi theme, under the Loom banner. It follows Pi's `tuiMode`, so fullscreen works as in Pi. It also follows Pi's settings for the external editor, padding, suggestions, terminal progress, the `/tree` filter and double Escape. The pickers, prompts and key handling are Pi's own components.
