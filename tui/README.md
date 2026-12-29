# loom

`loom` lets you use Pi Roam from your terminal. Pi Roam is an app where you work with AI agents. A conversation with an agent is called a session.

```text
+----------------+
| loom, terminal | --+
+----------------+   |     +---------+     +-------+
                     +-->  | Pi Roam | --> | Agent |
+----------------+   |     +---------+     +-------+
| Browser or app | --+
+----------------+
```

You see the same sessions in the terminal and in the app. The agent keeps working when you close `loom`.

## Install

### 1. Check your Node version

```sh
node -v
```

You need version 26.15.1 or newer. If yours is older, [install a new Node](https://nodejs.org) first.

### 2. Install loom and start Pi Roam

**On a Mac**, install the Pi Roam app and open it. Then run:

```sh
npm install -g @yassimba/loom-tui
```

**On Windows or Linux**, run:

```sh
npm install -g @earendil-works/pi-roam@latest @yassimba/loom-tui
pi-roam start
```

Open the link that `pi-roam start` prints.

### 3. Sign in

1. In Pi Roam, click your name at the top right.
2. Click **Sign in another device**.
3. If you see no link yet, click **Sign in another browser on this device**.
4. Click **Copy**. The link gives access to your Pi Roam, so do not share it.
5. Run `loom login` in your terminal.
6. Paste the link and press Enter. The link stays invisible when you paste it.

## Use it

Go to your project folder and start `loom`:

```sh
cd my-project
loom
```

Type a message and press Enter. In a new folder, `loom` first asks to create a Pi Roam project. Choose **Yes**.

| To do this                         | Type or press     |
| ---------------------------------- | ----------------- |
| Show the agent a file              | `@` and its name  |
| Stop the agent                     | Escape            |
| Choose another model               | `/model`          |
| Start a new session                | `/new`            |
| Open an earlier session            | `/resume`         |
| See all commands                   | `/help`           |
| See all keyboard shortcuts         | `/hotkeys`        |
| Close `loom`                       | `/quit`           |

In a pane of [herdr](https://herdr.dev) 0.9.2 or newer, `loom` shows in the list of agents, so herdr can tell you when the agent finishes. After herdr restarts, it opens the same session again.

## Fix a problem

| `loom` says                         | Do this                                                    |
| ----------------------------------- | ---------------------------------------------------------- |
| `Pi Roam is not here yet`           | Do step 2 again.                                           |
| `Pi Roam needs Node ... or newer`   | Do step 1 again.                                           |
| `Start Pi Roam first`               | Open the Mac app, or run `pi-roam start`.                  |
| `Sign in with loom login`           | Run `loom logout`. Then do step 3 again.                   |

To update `loom`, run `npm install -g @yassimba/loom-tui@latest`.
