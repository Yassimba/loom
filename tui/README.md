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

	On this computer `loom` signs itself in to your Pi Roam.

## Chat

Go to the folder you want to work in and start `loom`:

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

`loom` reaches a Pi Roam of yours, or one that somebody shares with you, through
Radius.

1. On the computer it runs on, open Pi Roam and turn on **Global → Radius →
   Remote access**.
2. On this computer, install Pi Roam and `loom` as above. `loom` uses parts of
   Pi Roam, which need not be running.
3. Type `/login` in `loom`, or run `loom login` outside it, and choose the Pi
   Roam to use. If the Pi Roam on this computer is signed in to Radius, that is
   all. Otherwise you sign in to Radius first.

From then on `loom` opens that Pi Roam, and says `On <its name>` below the
message. The agents work on that computer, so:

- a new chat starts in a new empty folder there. `/resume` lists the others;
- `loom -c` continues the latest chat of all;
- `!command` and the terminal parts of its plugins do not run here. Your own
  extensions do.

To go back to the Pi Roam on this computer, type `/login` and choose it, or
`/logout`.

`loom login --code` signs in to Radius with a code that you confirm on another
device. Use it when this computer has no browser, or to use another Radius
account than your Pi Roam has.

## Extend

`loom` is Pi's own screen on top of Pi Roam, so it runs
[Pi extensions](https://pi.dev/docs/latest/extensions). They can add commands,
shortcuts, widgets and dialogs, replace the editor, and change how messages and
tools are drawn.

**With a Pi Roam plugin.** Put a `tui.ts` beside the plugin's `plugin.json`. It
loads while the plugin is on, for the owner of the Pi Roam. `ctx.roam` reaches
the plugin's own server code, and `ctx.roam.open(session)` shows another session.

As an example, this plugin asks its server a question. Make a folder with a
`README.md` that starts with `# Polls`, and these files:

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

Add it with `pi-roam plugin install <folder>` and type `/reload` in `loom`. Then
`/poll lunch` shows the answer of the server.

After a change in `tui.ts`, type `/reload`. After a change in the other files, run
`pi-roam apply` first.

**Without a plugin.** Put a `.ts` file, or a folder with an `index.ts`, in
`~/.pi/agent/loom-extensions`. To use an extension you already have, make a file
that holds `export { default } from '/path/to/extension.ts'`.

An extension here cannot change the agent, because the agent runs in Pi Roam.
Tools, prompts and hooks on model requests belong in the plugin's `worker.ts` or
`server.ts`. `loom` names the parts of an extension that do nothing. What
`pi.appendEntry` keeps lasts until you leave the session.
