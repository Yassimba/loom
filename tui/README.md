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

4. Install `loom` and connect it to Pi Roam:

	```sh
	npm install -g @yassimba/loom-tui
	loom login
	```

	Follow the steps it shows. Don't share the sign-in link, because it gives
	access to your Pi Roam.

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
| See every command                             | `/help`          |
| Leave                                         | `/exit`          |
| Get the newest `loom`                         | `loom update`    |
