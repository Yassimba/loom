# loom

Chat with your AI agents in a terminal. The agents run in
[Pi Roam](https://pi.dev/roam), a separate app on your computer.

## Install

1. Install [Node](https://nodejs.org) 26.15.1 or newer.

2. Install and open Pi Roam.

	**Mac:** [download the app](https://pi.dev/download) and open it.

	**Windows or Linux:** run these commands, then open the link they print:

	```sh
	npm install -g @earendil-works/pi-roam@latest
	pi-roam start
	```

3. In Pi Roam, sign in to an AI provider, such as OpenAI. Without one, agents
   can't answer.

4. Install `loom`:

	```sh
	npm install -g @yassimba/loom-tui
	```

	It signs itself in to the Pi Roam on this computer.

## Chat

Start `loom` in the folder you want to work in:

```sh
cd my-folder
loom
```

Type a message and press Enter.

| You want to                                   | Type             |
| --------------------------------------------- | ---------------- |
| Continue your last chat in this folder        | `loom -c`        |
| Start a chat in a new, empty folder           | `loom --scratch` |
| Start another chat, while in `loom`           | `/new`           |
| Turn this folder into a Pi Roam project       | `/project`       |
| Use a Pi Roam on another computer             | `/login`         |
| See every command                             | `/`              |
| Leave                                         | `/exit`          |
| Get the newest `loom`                         | `loom update`    |

## Use a Pi Roam on another computer

You can use another Pi Roam of yours, or one that somebody shares with you. The
connection goes through Radius, the service behind Pi's remote access.

1. On the other computer, open Pi Roam and turn on **Global → Radius → Remote
   access**.
2. On this computer, [install](#install) Pi Roam and `loom`. Pi Roam does not
   have to be running.
3. Run `loom login`, or type `/login` in `loom`. Sign in to Radius if it asks, and
   choose the Pi Roam to use.

`loom` now opens that Pi Roam every time, and shows `On <its name>` below the
message box. The agents work on the other computer, so:

- a new chat starts in a new empty folder there. `/resume` lists the other chats.
- `loom -c` continues the latest chat of any folder.
- `!command` does not work, and neither do the terminal parts of its plugins. Your
  own extensions do.

To go back to the Pi Roam on this computer, type `/logout`.

If this computer has no browser, or you want another Radius account than your Pi
Roam uses, run `loom login --code`. It gives you a code to confirm on another
device.

## Extend

`loom` runs [Pi extensions](https://pi.dev/docs/latest/extensions). They can add
commands, shortcuts, widgets and dialogs, replace the editor, and change how
messages and tools are drawn.

An extension here cannot change the agent, because the agent runs in Pi Roam. Put
tools, prompts and hooks on model requests in the `worker.ts` or `server.ts` of a
Pi Roam plugin. What `pi.appendEntry` keeps is lost when you leave the session.

**Without a plugin.** Put a `.ts` file, or a folder with an `index.ts`, in
`~/.pi/agent/loom-extensions`. To use an extension you already have, make a file
that holds `export { default } from '/path/to/extension.ts'`.

**With a Pi Roam plugin.** Put a `tui.ts` beside the plugin's `plugin.json`. It
loads while the plugin is on, and only for the owner of the Pi Roam. `ctx.roam`
reaches the plugin's own server code, and `ctx.roam.open(session)` shows another
session.

This example plugin asks its server a question. Make a folder with a `README.md`
that starts with `# Polls`, and these files:

```json
// plugin.json, without this line
{
  "name": "acme.polls",
  "title": "Polls",
  "version": "1.0.0",
  "description": "Asks everyone a question."
}
```

```ts
// contract.ts: what the server offers
import { method, obj, plugin, Server, str } from '@earendil-works/pi-roam/v1';

export const Polls = plugin('acme.polls').remote('polls', {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({}),
  methods: { ask: method(obj({ about: str() }), obj({ question: str() })) },
});
```

```ts
// server.ts: runs in Pi Roam
import { allow, constant, defineFacet, deny } from '@earendil-works/pi-roam/v1';
import { Polls } from './contract.ts';

export default defineFacet((host) => {
  host.serve(Polls, () => ({ ask: async ({ about }) => ({ question: `Who wants ${about}?` }) }), {
    admit: (_params, who) => constant(who.kind === 'person' ? allow({}) : deny('people only')),
  });
});
```

```ts
// tui.ts: runs in loom
import { Polls } from './contract.ts';

export default function (pi) {
  pi.registerCommand('poll', {
    description: 'Ask everyone a question',
    async handler(about, ctx) {
      const { host, context } = ctx.roam;
      const polls = await host.get(Polls, {}, context);
      try {
        const { question } = await polls.ask({ about }, context);
        ctx.ui.setWidget('poll', [question]);
      } finally {
        polls.release();
      }
    },
  });
}
```

Run `pi-roam plugin install <folder>` and type `/reload` in `loom`. Then
`/poll lunch` shows the server's answer.

After a change in `tui.ts`, type `/reload`. After a change in the other files, run
`pi-roam apply` first.
