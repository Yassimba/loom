# @yassimba/pi-fast

Use `/fast` in Pi to ask OpenAI, Codex and xAI for priority responses. Each request then has `service_tier: "priority"`, and Pi's status line shows `fast`.

Priority may cost more. The provider decides whether to accept the request and how to bill it. `fast` means you asked for priority, not that you got it.

## Install and use

```bash
pi install npm:@yassimba/pi-fast
```

Run `/fast` to turn Fast Mode on or off. To start a session with it on:

```bash
pi --fast
```

Your choice is saved in the session and comes back when you resume it. New sessions start with Fast Mode off.

## Which models use it

All models from the Pi providers `openai`, `openai-codex` and `xai`. The provider may still reject or ignore the request for some models or accounts.

With another provider's model, Fast Mode pauses. It resumes when you switch back.

## Subagents

`/fast` also applies to Pi subagents you start afterwards, not to ones already running. It passes your choice on in `PI_FAST_DESIRED`: `1` for on, `0` for off.

At startup, `--fast` comes first, then `PI_FAST_DESIRED`, then the choice saved in the session.

## Upgrade from version 2

Version 3 has no settings file. You can delete `pi-fast.json` from `~/.pi/agent/extensions/` and `.pi/extensions/`.

- `supportedModels` is gone: the three providers above are fixed.
- `persistState` is gone: the choice is saved per session, and `pi --fast` starts a session on.
- The `footer` settings are gone: the label shows in Pi's status line.

## Attribution

Based on [studioarray/pi-openai-fast](https://github.com/studioarray/pi-openai-fast), commit [`e82ed32`](https://github.com/studioarray/pi-openai-fast/commit/e82ed32f1b7c5a946d441d948da33de40da7b04a), under the MIT License. The upstream project was inspired by [pi-better-openai](https://github.com/mattleong/pi-better-openai/).
