# loom — Pi Roam in the terminal

A client for the Pi Roam on your own computer, for macOS, Windows and Linux. `loom` uses Pi TUI for editing and rendering and connects directly over Chord. It does not import standalone Pi CLI sessions, start another agent, or require Bottle-Chat.

## Install

You need [Node](https://nodejs.org) 26.15.1 or newer. Node 24.12 is enough on a Mac with the Pi Roam app.

**macOS**: install the Pi Roam app and open it. Then run:

```sh
npm install -g @yassimba/loom-tui
```

**Windows and Linux**: the Windows app does not bring Pi Roam itself, so install both and start it:

```sh
npm install -g @earendil-works/pi-roam @yassimba/loom-tui
pi-roam start
```

Pi Roam says that its Windows support is still in progress.

Then sign in once, in a private local terminal:

```sh
loom login
loom
```

In Roam, go to **Your settings → Sign-ins and security → Sign in another device**. Paste the one-time sign-in link into the hidden prompt, never into chat. Use localhost or 127.0.0.1 on the detected port, or an HTTPS device link for this computer’s own Tailscale DNS name (verified with `tailscale status --json`). Redemption and Chord stay on loopback. The bearer token is stored in a mode-0600 file inside `~/.config/pir`. `loom logout` revokes the sign-in and deletes the file. If you lose access, revoke the sign-in from Roam.

`loom doctor` checks the connection. To update, run the `npm install` line again.

At every start, `loom` uses the packages of the Pi Roam it finds, without changing them, so it follows a Roam update by itself. It looks for the newest one the Mac app unpacked, then for one from npm. Set `PIR_RUNTIME` to a folder containing `node/` and `pi-roam/` to use another. Everything works from Roam 1.12. Another version also starts, and `loom` says which list (skills, prompt templates or models) it could not read from it.

## Mermaid diagrams

Loom renders fenced `mermaid` blocks in assistant replies as colored terminal diagrams using [loom-mermaid](../extensions/loom-mermaid/README.md). No plugin install is needed. Resize the terminal to redraw; unsupported diagrams remain readable as source. The original Markdown stays in Roam.

## Everyday use

- `loom` opens an empty screen; your first message makes the session, in the deepest matching local project. Until then nothing is added to Roam, so you can look around, `/resume` something or leave. In a project, the model, thinking level and folders you choose first go into the new session. `loom "Review this diff"` sends that message at once. If no local project contains the working directory, the first message asks before registering the folder as a new project under Global. Select No or press Esc to leave it unregistered.
- `loom -c` continues the latest session in the project or opens the picker. `loom sessions` prints IDs for `loom --session ID`.
- Type `/` for commands, `/skill:` or `@` for skills, and Tab to complete. `/skill:blueprint this` and `@blueprint this` both send a native Roam skill mention. Skill names come from Roam when you open a session; reopen it after adding skills. `@src/app.ts` attaches a file or folder: Roam gives the agent what it says, and shows it a picture. Write `@"my notes.md"` when the path has spaces. `@` completes files on the session’s machine, through Pi’s own search on this computer when `fd` is installed, else through Roam.
- `/` also offers your prompt templates (`~/.config/pi/prompts`, and `.pi/prompts` in the project). `/review 12` sends the template with its arguments filled in.
- `!git status` runs a command on this computer, in the session’s folder, and shows its output. Loom adds that output to your next message, so the agent sees it; it doesn’t start the agent. `!!git status` keeps the output from the agent, and it leaves the screen with your next message. Escape stops the command. Prompt templates go without the output, which then waits for the message after. This works only when the session’s folder is on this computer.
- While the agent’s subagents work, a tree above the editor shows each one’s task, rounds of tools (`↻`), tokens, time and what it is doing. A list below the editor opens them: press ↓ or ← in an empty editor, choose with ↑ and ↓, and press Enter (or click one in fullscreen). Its conversation then takes the screen, and what you type goes to it. Escape goes back to the main conversation. In the list, `x` twice stops one. `/agents` also lists those that ended.
- Escape stops the agent and puts your queued messages back in the editor. Up recalls what you said, also in a session you reopened.
- `/new` starts a fresh session in the active session’s project, machine and working folder, including after `/resume`. Like `loom`, it makes the session at your first message. It leaves the old session running. `/name <name>` renames the session. `/archive` archives it and leaves you in a fresh one; it asks first while the agent is working. `/restore` picks an archived session, brings it back and opens it. Both use Roam’s own Archive, so what you archive in one shows in the other. To get a session of an archived project back, restore the project in Roam. `/earlier` loads older history. `/compact` summarises earlier context, and `/compact keep the API decisions` says what the summary should keep. Roam also compacts by itself when the context is nearly full, with Pi’s default limits.
- `/add-dir ../backend` or `/add-dir backend` includes another folder, by path or by name on the session’s machine. In a project whose folders you may change, it asks who gets it: this session, or every session in the project, also those you start later. A folder of the session that you add to the project moves there. While folders are suggested, Tab opens the highlighted one and Enter picks it; Enter again adds it. `/dirs` lists the added folders by who has them, and `/rm-dir` forgets one; no files are deleted. They are the same folders as in the folder panel below Roam’s composer. The working folder and permissions stay as they are.
- `/session` shows the name, model, message counts, tokens and what each agent cost. `/copy` copies the last reply. `/thinking high` sets the level at once, from those the model has, and `/model` and `/thinking` complete what follows them.
- `/export` saves the whole conversation as a page in the folder you started `loom` in; `/export ~/chat.html` picks the place. A name ending in `.jsonl` saves a Pi session file, which `/import` in Pi opens.
- `/settings` is Pi’s settings screen, with the settings Loom follows. It changes your Pi settings file, so Pi follows too; **Auto-compact** alone belongs to the Roam session.
- `/status` shows the exact session ID and conversation. `/refresh` reattaches to the same session without starting a new one.
- Sending while busy steers the current run. If a submission fails, check the transcript before sending again. The client never automatically resends a prompt after reconnecting. Drafts are held in memory per conversation.

## Look

Loom draws with stock Pi’s own blocks in the theme from your Pi settings (`theme` in `~/.pi/agent/settings.json`): your messages on their background, replies, folded thinking, errors, tool boxes, the pickers and the footer. As in Pi, the editor’s border colour follows the thinking level. While the agent works, Pi’s spinner and “Working” sit in that border. Thinking starts folded or unfolded as `hideThinkingBlock` in your Pi settings says. A theme that follows the system’s light or dark mode switches while Loom runs.

Loom also follows these Pi settings: `externalEditor`, `editorPaddingX`, `outputPad`, `autocompleteMaxVisible`, `markdown.codeBlockIndent`, `treeFilterMode`, `showHardwareCursor`, `terminal.clearOnShrink`, `terminal.showTerminalProgress` and `doubleEscapeAction` (Roam has no forks, so `fork` opens `/tree` too). `/settings` changes them while Loom runs. Changes made elsewhere, and `tuiMode`, need a restart.

Loom follows `tuiMode` in your Pi settings. With `fullscreen` it uses Pi’s fullscreen screen: the conversation scrolls above a fixed editor and footer, with Pi’s scrollbar, mouse-wheel scrolling, copy on select, clickable links, transcript search and jumps between your prompts (the `tui.altScreen.*` keys; `/hotkeys` does not list them). The `fullscreenScrollbar`, `fullscreenCopyOnSelect`, `fullscreenWheelScrollLines` and `fullscreenExitOutput` settings apply. As in Pi, leaving prints the conversation into the shell, or with `resume-hint` only the command that reopens the session. Without `fullscreen`, scrolling and selection are the terminal’s own.

The screen opens with the [Loom banner](../extensions/loom-banner), the same logo Loom shows in Pi. A terminal narrower than 48 columns gets its name alone.

## In herdr

In a pane of [herdr](https://herdr.dev), Loom shows in the list of agents as `loom`, working or idle, so herdr can tell you when the agent finishes. This follows the main agent of the session on screen, also while you look at a subagent. After herdr restarts, it opens the same session again; for that, `loom` has to be on your `PATH` and herdr 0.9.2 or newer. There is nothing to install.

## Footer

The footer is stock Pi’s, fed from Roam:

```text
~/code/loom (main) • Fix the footer
↑12k ↓4.6k R80k W900 CH93.8% $1.234 16.3%/200k          (anthropic) claude-opus • high
```

- Line one: the session’s folder, its git branch when the folder is on this computer (it follows a switch as it happens), and the session’s name.
- Line two: tokens in and out, cache reads and writes, the cache hit rate of the newest reply, the cost, how full the context window is, then the model and thinking level. The provider is named when more than one offers models.
- The tokens are Roam’s own ledger for the conversation on screen, not just the messages loaded. The cost is Roam’s for the whole session, its subagents included. `/session` shows it for each agent.
- `?` for the context means no reply has arrived since the last compaction, so its size is unknown. As in Pi, `(auto)` says the session compacts by itself.
- A third line appears only while the connection to Roam is down.

Tool calls show in stock Pi’s boxes, in the theme from your Pi settings: the call, a short preview of its output and how long it took.

## What is Pi’s own

The screen is built from stock Pi’s components: its editor with the working spinner, message and tool blocks, compaction block, pending-messages lines, footer, question box, and the model, thinking, session and tree pickers; its key manager, theme, settings and clipboard. Loom’s own code is what talks to Roam and what stands in for a local Pi session where a component expects one. Pi’s package exports most of these; the theme, the spinner, the key manager, the clipboard readers and the scoped-models picker are reached inside the package, which is why Pi stays pinned to one exact version.

## Shortcuts

The keys are stock Pi’s, and Loom reads Pi’s own `keybindings.json` (`~/.pi/agent/keybindings.json`, or the folder `PI_CODING_AGENT_DIR` names), so one file remaps both. `/hotkeys` lists every action with its keys now and the name to use in the file; `/reload` reads the file again.

```json
{
  "app.model.select": "ctrl+k",
  "app.session.new": ["ctrl+shift+n"],
  "app.model.cycleForward": []
}
```

A value replaces the default, a list gives several keys and an empty list switches the action off. `tui.*` names remap the editor and the lists, as in Pi. Loom reads and migrates the file with Pi’s own key manager, so a file that is not valid JSON is ignored without a word, as in Pi; Loom does say at startup when one key is given to two actions. An action only Pi has, such as `app.session.fork`, is ignored. `app.session.new` and `app.session.tree` have no default key, as in Pi.

The defaults on macOS and Linux. Pi binds some keys differently on Windows, so look at `/hotkeys` there:

| Key | Does |
| --- | --- |
| Enter, Shift+Enter | Send, new line |
| Alt+Enter | Queue the message as a follow-up for when the agent finishes |
| Alt+Up | Take your own queued messages back into the editor |
| Escape | Stop the agent |
| Ctrl+C | Clear the editor; twice to exit |
| Ctrl+D | Exit when the editor is empty. The agent keeps working |
| Esc twice | Open `/tree`, when the editor is empty |
| Ctrl+Z | Suspend to the shell; `fg` returns |
| Ctrl+L | Choose the model (`/model`, or `/model sonnet` to search) |
| Ctrl+P, Shift+Ctrl+P | Next and previous model |
| Shift+Tab | Next thinking level |
| Ctrl+O, Ctrl+T | Show or hide tool output, thinking |
| Ctrl+G | Write the message in Pi’s `externalEditor`, else `$VISUAL` or `$EDITOR` |
| Ctrl+V | Paste text, or attach copied files or an image. For a session on another machine, Loom first copies them to Roam’s uploads folder there |
| Ctrl+X | Copy the last finished reply |
| Ctrl+R | Pick a session (`/resume`). Loom’s own: stock Pi has no key for it |

Inside a picker the keys change meaning, as in Pi:

| Picker | Keys |
| --- | --- |
| Sessions (`/resume`) | Pi’s own picker: this project’s sessions, Tab for all, type to search names and what was said, Ctrl+N named only, Ctrl+P show the session id, Ctrl+S sort, Ctrl+R rename, Ctrl+D archive (it asks first and says “delete”; `/restore` brings it back) |
| Archived sessions (`/restore`) | The same picker, by name and with the newest archived first; Enter restores a session and opens it |
| Model (`/model`) | Tab switch between all models and the scoped ones |
| Models for Ctrl+P (`/scoped-models`) | Enter toggle, Ctrl+A all, Ctrl+X none (only the matches while searching), Ctrl+P toggle the provider, Alt+Up and Alt+Down reorder, Ctrl+S keep for later runs |
| Thinking (`/thinking`) | Enter use, Ctrl+S use and remember for this model |
| Conversation (`/tree`) | Ctrl+O and Shift+Ctrl+O cycle the filter, Ctrl+D default, Ctrl+T no tools, Ctrl+U your messages, Ctrl+L labelled, Ctrl+A all, Alt+Left and Alt+Right fold a turn, Shift+L label, Shift+T label time |

Where Loom differs from Pi, because Roam owns the session:

- Pi deletes a session; Loom archives it, which Roam can undo. The picker is Pi’s, so its hint still says “delete”, “Current Folder” means the project you are working in, and the session on screen cannot be archived from it: use `/archive`.
- `/tree` is Pi’s browser over one line of conversation: Roam has no branches, so its branch keys have nothing to move between, Enter on one of your messages puts its text back in the editor, and nothing forks. Labels last until Loom exits.
- Pi pastes the path of a file or image; Loom attaches it with `@`, so the agent gets it with your message.
- The Ctrl+P model list starts as the one in Pi’s settings (`enabledModels`). Ctrl+S in `/scoped-models` saves Loom’s own, which then replaces it, in `~/.config/pir/models.json` beside the remembered thinking levels. Pi’s settings stay as they are, and a thinking level in a pattern (`sonnet:high`) is ignored.
- Neither changes a Roam default; Ctrl+S in the model picker (Pi’s “set as default”) is not wired.

Pictures that tools read are drawn in terminals that can (Kitty, Ghostty, iTerm2 and others), as `terminal.showImages`, `terminal.images` and `terminal.imageWidthCells` in your Pi settings say. Pictures in messages show as their path.

No local extension loading. Reopen a session to refresh externally changed settings.

## Run it from this repository

```sh
cd tui
npm ci
mkdir -p ~/.local/bin
ln -s "$PWD/bin/loom" ~/.local/bin/loom
```

An edit applies at the next start.

## Verify

`npm run check` type-checks; `npm test` runs offline tests. `npm run integration` needs Node 26.15.1 and starts a disposable loopback Roam server with an isolated home, streams a synthetic reply from a local test endpoint, verifies terminal rendering and history from a second client, queues and takes back a follow-up, changes the thinking level, renames and archives a session, then stops the server. `npm run installed` builds the npm package, installs it in a folder of its own beside the newest Pi Roam and signs it in. `npm test` reads a pasteboard of its own, never your clipboard. It doesn't use your account or test inference.
