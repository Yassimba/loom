# loom

Chat with your [Pi Roam](https://pi.dev/roam) agents in a terminal.

## Install

1. Install [Node](https://nodejs.org) 26.15.1 or newer.

2. Install Pi Roam and `loom`.

	**Mac:** open the [Pi Roam app](https://pi.dev/download), then run:

	```sh
	npm install -g @yassimba/loom-tui
	```

	**Windows or Linux:** run these commands, then open the link they print:

	```sh
	npm install -g @earendil-works/pi-roam@latest @yassimba/loom-tui
	pi-roam start
	```

3. In Pi Roam, sign in to an AI provider. Without one, agents can't answer.

4. Connect `loom` to Pi Roam and follow the steps it shows:

	```sh
	loom login
	```

	Don't share the sign-in link. It gives access to your Pi Roam.

5. Start `loom` in the folder you want to work in:

	```sh
	cd my-project
	loom
	```

Type a message and press Enter. Type `/help` to see all commands, and `/exit` to leave.

## Chat without a project

The folder doesn't have to be a Pi Roam project:

- `loom` in any folder starts a chat that works there.
- `loom --scratch` starts a chat in a new empty folder.
- `/project` makes the folder a project and moves the chat into it.
