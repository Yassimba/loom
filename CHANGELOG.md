# loom

## 3.22.0

### Minor Changes

- af8c77e: In Pi Roam, you now get a notification every time someone tags you, even if they typed your name by hand. Start a message with someone's name and Pi won't answer it, because it's for them.
- 2912074: In Pi Roam, press **Annotate** to comment on a few words, a message, a picture or a part of a chart. Tag someone with `@` to ask them instead of Pi. It replaces **Cite** and the **Quote** button under an answer.
- da8a4ef: Split chat is now called **Split and zoom anything**, because it works on any pane in Pi Roam. Each pane now has buttons to split it or make it fill the window. Split one, and you choose what opens there. The chat stays on the line you were reading, and your caret stays in your message. On a phone, the bars go away while you read down.
- 6f33dca: In Pi Roam, it's easier to find something in a long chat. The marks on the right are your messages, pictures, errors and more. Click one to jump to it.
- af8c77e: In Pi Roam, the new **Loom guide** in the sidebar has things to try and shows what's new. If it's your own Pi, you can update Loom there too.
- af8c77e: In Pi Roam, Pi can draw how your code fits together, and what your changes do to it. Open a project and ask for a drawing.
- af8c77e: In Pi Roam, more chats fit in the sidebar, and the ones that need you come first in your Inbox. Want to see just one project? Use the filter next to **Search**.
- 7b2c146: In Pi Roam, type `/write-like-you-talk` with a text or a file, and Pi rewrites it the way you'd tell a friend. It works in Pi too.

### Patch Changes

- f0316a8: Pi Roam does much less work while an answer is written or you type a message. Some rules of Loom's sidebar made the browser check the whole page again for every word.
- effed70: In Pi Roam, dragging the strip beside a chat no longer sometimes jumps to the newest message.

## 3.21.2

### Patch Changes

- 54ff5d3: The context meter below the message box in Pi Roam counts up to your auto-compact budget, such as 120K/300K, instead of the model's full size.

## 3.21.1

### Patch Changes

- a3b6a2b: A session that someone shares with you no longer warns that its model isn't offered any more, and shows the model's name and context size.

## 3.21.0

### Minor Changes

- 37cc9ae: Press `Cmd+K` in Pi Roam and choose **Always use ADHD mode** to turn it on in the open chat and in every new one you start. **Stop always using ADHD mode** undoes it for new chats.
- 1106c3c: Beads in Pi Roam now shows what your agents do. Each bead shows its chats and whether they work, failed or wait for you, and the sidebar counts what needs you. Resume a bead that stalled, and link a chat to a bead or make a bead for it. When you answer a question, its agent now goes on by itself. This replaces Agent Graph, which is gone from Whiteboard.
- 37cc9ae: Cite in Pi Roam also comments on a whole answer or picture, and on one part of a card, chart or diagram, such as a bar, a table cell or a box. Press a step of the path above the comment to pick a bigger part. `Cmd+Option+M` (`Ctrl+Alt+M`) cites the selected text or the last answer, and Cancel asks before it throws your comment away. You can now select text in GenUI cards.
- cca0360: GenUI cards in Pi Roam can now tell a story in steps, such as a normal day, a failure and the fix: as tabs, a player or a list. A legend says what the colors and numbers of each step mean. Drawings of your own plugins can follow the same steps with `stepFields`, and `loadsFrom` says which parameters make a component load its data again.
- 37cc9ae: Image strip: see the images that your agent and its subagents look at, right in the Pi Roam chat, under the work they belong to. Select one to see it full size.
- 37cc9ae: In Pi Roam, type `/` at the start of a message to pick a skill. `@` still works anywhere in a message.
- 37cc9ae: New Pi Roam plugin **System resources**: three small bars under the message field show how busy your computer is. Hover over them to see your CPU, memory, disk and network speed, and which programs take the most.

### Patch Changes

- cca0360: Beads: `br` and its installer now take the proxy from your shell or from the server, and never mix the two
- 37cc9ae: The row under the message field in Pi Roam is straight again: the model, the bead, the buttons and the figures stand on one line. The folder button also keeps its normal icon when it shows a count.
- cca0360: Shared sessions: search no longer returns a session that two Pis claim, just as the list already hides it
- 37cc9ae: GenUI no longer shows a card whose checkboxes or other inputs look filled in while the rest of the card ignores them. Your agent is told what to change first. What you select in a card now always gets a clear outline.
- cca0360: Pi Roam does less work while an agent writes: Loom's theme and Split chat no longer make the browser restyle the whole page for each word. Each chat also takes about 2 MB less memory with GenUI on.
- 139635f: Agents in Pi Roam are told to search your other sessions before they recommend a setting or fix, so they are less likely to suggest what you already did.
- 37cc9ae: Pi Roam: shared sessions show right after a restart instead of up to a minute later, and Pi looks for new ones when you come back to its tab
- 37cc9ae: Automations say custom schedules in words, such as "At 9:00 AM, on day 1 of the month". Pipeline logs no longer show leftover codes of links and window titles. OpenCode 2 gets the full description of every skill.
- 37cc9ae: In the terminal client, your first message now uses the model, thinking level and folders you see, also when you change them while the session is being made. What you change without a connection is kept until it is back. If Pi Roam refuses a change, your message waits in the editor.
- 37cc9ae: Loom theme: swipes, the drag that merges two areas, model search and most icons now run on maintained open source libraries. In model search, the best match comes first.

## 3.20.0

### Minor Changes

- 444e057: In Pi Roam, **Loom skills** now has **ADHD mode**: answers that start with the next action, use numbered steps and stay on topic. Turn it on in a chat with the brain beside **Send**, or for every new chat under **Preferences**. In the terminal client, type `/adhd` or `/adhd always`.
- 804352f: In Pi Roam, **Whiteboard** now has **Agent Graph**, a live map of what your agents and their subagents are doing. Open it from the sidebar, and click a card to open its chat. On a whiteboard, hover over a session to see the same.
- d4cc3e7: In Pi Roam, **Loom theme** has a ← in the title bar of Home, Plugins and settings that opens your last chat in one click.
- d4cc3e7: In Pi Roam, the new plugin **Beads** shows the issues you keep with beads_rust (`br`), from all your projects, as a list, a board or a graph. **Start** opens a chat that works on an issue, and each issue shows the chats that work on it. In the terminal client, type `/beads` or `/bead`.
- d4cc3e7: In Pi Roam, the new plugin **Cite** lets you comment on exact words: select text in a chat, press **Cite** and write your comment. It is a copy of [Cite](https://github.com/dbachelder/pi-roam-cite) by Dan Bachelder. If you have that one too, turn it off.
- e592a71: **Code view** in Pi Roam: drag over lines to comment on them or to ask about them, tick off the files you have read, see the old lines beside the new ones, and browse all files of the project. Long lines now wrap, and on a phone the buttons are larger and near your thumb.
- d4cc3e7: In Pi Roam, the new plugin **Code view** lets your agent show code and diffs in the chat: ask "how does the login look?" or "what did you change?". Its pane **Changed files** (⌘O or Ctrl+O) lists what changed in the order your agent would read it, shows which functions changed, explains the lines you pick, shows types and references, and lets you edit an uncommitted file in its diff.
- d4cc3e7: In Pi Roam, the new plugin **GenUI** lets your agent answer with a card you can use, such as a form, a chart, a checklist or a small calculator. It also draws rich charts that you can click, such as heat maps, treemaps and flows, and shows screenshots with numbered notes. It is based on the plugin **Cards**. If you have that one, turn it off. Your own Pi Roam plugin can add parts to these cards: import `@yassimba/loom/genui`.
- d4cc3e7: In Pi Roam, **Tags in your Inbox** is now **Inbox tags and notifications**: it notifies you when something new is in your Inbox, or when an agent is done if you press the new bell beside **Send**. For your phone and other computers, turn it on in each browser under **Notifications** in your settings. It replaces **Notifications through Radius** and Pager, so remove Pager if you have it, or you get each notification twice.
- d4cc3e7: In Pi and Pi Roam, your agent now counts lines of code with [tokei](https://github.com/XAMPPRocky/tokei) instead of guessing, and keeps your own code apart from vendored, generated and lock files. Install tokei first, for example with `brew install tokei` or `winget install XAMPPRocky.tokei`.
- 5bca160: In Pi Roam, the new plugin **Loom theme** gives Pi a calm look: soft greys, one frame around the sidebar and title bar, and pill tabs. It now includes **Calm sidebar**. To keep Pi's own look, turn it off under **Plugins**.
- d4cc3e7: In Pi Roam, **Loom theme** has a new model picker under the message box. Star your favorite models, see which account each one uses, and set the thinking level in the same panel. Each model remembers its level. On a phone it opens as a sheet that you swipe away. The button is shorter: it shows the thinking level as signal bars.
- fe308a5: `/grill-me`, `/grill-with-docs` and `/bdd` ask you one question at a time again.
- d4cc3e7: In Pi Roam, **Search sessions**, **Shared sessions** and **Private sessions** are now one plugin: **Search and shared sessions**. It is on unless **Shared sessions** was off, and it signs in to the Pi Roams that others share with you. To stop that, turn it off under **Plugins**.
- d4cc3e7: In the terminal client, a plugin can show another session with `ctx.roam.open(session)`.
- d4cc3e7: In Pi Roam on a phone, **Loom theme** has a button for the sidebar at the bottom left, under the message box. On an iPhone, a swipe from the edge of a chat opens the sidebar instead of going back a page. The sidebar also opens again after Safari loses the page's history.
- 6d8394a: `/release` now writes pull and merge requests that also show proof that the change works, and what could go wrong when you merge it.
- d4cc3e7: In Pi Roam, your agent can now open a message it found in your earlier sessions and read the ones around it, also in archived sessions. Search results no longer repeat the same text.
- a88932c: In Pi Roam, the new plugin **RTK** shortens the output of your agent's commands with [rtk](https://github.com/rtk-ai/rtk), so that a chat uses fewer tokens. Install rtk first, for example with `brew install rtk`.
- d4cc3e7: In Pi Roam, **Subscriptions** has a calmer look: rings at the bottom of the sidebar, and a card with a line for each limit.
- 0f50c73: Subscriptions can show the usage of providers that another Pi Roam plugin reads, such as your company's own gateway.
- 5bca160: In Pi Roam, **Loom theme** lets you swipe a session in the sidebar to archive it. On your phone, swipe to the right and tap **Archive**. On a trackpad, swipe either way with two fingers. To bring it back, click **Undo** or press Cmd+Z (Ctrl+Z on Windows and Linux) within a few seconds.
- a2dab7f: In Pi Roam, **Loom theme** shows a small turning orb while an agent works, in place of Pi's running dots. It is the one InNeR shows while it solves a load flow. It has the color of the chat's project in Threads, and outside a project it is white, or black in light mode.
- 6de9283: In Pi Roam, **Zoom the pane** now works on every page and in a terminal, and fills the whole window.

### Patch Changes

- 30236ce: In Pi Roam, your agent now gets up to the last 30 messages of a session that someone shares with you. Tool calls no longer count toward that number, and what people there say to each other is included.
- b0064a0: Loom adds less text to each chat, so it uses fewer tokens.
- d4cc3e7: In Pi Roam, a tag still reaches your Inbox if Pi stops right after the message was saved. A webhook address on your Pi's own address, such as one from Tailscale, no longer says that it only works nearby: it may be open to the whole internet.
- 974046b: `/code-review` now also reviews uncommitted and new files, and no longer cuts its reports at 400 words. `/tdd` warns about mocks that behave in a way the real dependency never would.
- d8e61fd: In Pi Roam, the mark of a working session on a closed **Shared sessions** folder is now centred in its row.
- da6977a: `loom -r` and `loom -c` work in a folder that two projects share.
- c7e41ab: At a limit, **Subscriptions** no longer moves a chat to a Claude account that is used up for its model, and first asks Anthropic again whether that account can cost extra. An account no longer disappears for a minute when another page that was reading it closes.
- d4cc3e7: In Pi Roam, **Loom theme** now looks right on your phone. A chat uses the full height, and Search and the Pi mark that takes you Home are back in the sidebar.
- d4cc3e7: In Pi Roam, **Loom theme** on a phone keeps clear of the notch and the home bar, also with the phone on its side. While you type, there is more room for the chat. More small buttons are easy to tap, and tooltips no longer cover the tabs.
- d4cc3e7: In Pi Roam, **Loom theme** is easier to use with your thumb. The sidebar opens with a swipe from close to the screen's edge, @ and / lists put the best match at the bottom, chat text is larger, and small buttons and the Apps list are easier to tap. With **Threads**, Search and New are at the bottom of the sidebar.
- 5fec29c: In Pi Roam, an arrow you bent on a whiteboard now stays neat when your agent moves what it points at.
- 680cdd1: The whiteboard says when something on it is too big to save.

## 3.19.0

### Minor Changes

- 8b0a111: You can now drag a session someone shares with you onto a whiteboard in Pi Roam. It shows its name and status there, and a click opens it.
- 8b0a111: The color of a session on a whiteboard in Pi Roam now says whose it is: yours are blue, and each other person has a color of their own. Hover over it for their name. The robots do the same.

## 3.18.0

### Minor Changes

- e8ab84c: Sessions someone tagged you in stand in yellow at the top of Pi Roam's `@` list. Pick one, and the agent gets the session and the message that tagged you.
- e8ab84c: Pipelines connects to GitLab and GitHub with a token you paste in the page, and no longer needs `glab` or `gh`. A pipeline now shows its stages from left to right.
- 3616fe9: Pipelines only shows the projects you added to Pi, no longer every repository on your computer, so **Mine** and **All** are gone. To see another project, add it to Pi. The first load is faster.
- e8ab84c: A session someone tags you in is highlighted in Pi Roam's sidebar. Tags in sessions shared with you are highlighted as well, and now come to your own Inbox.

### Patch Changes

- 3cb8668: In Pi Roam's `@` list, sessions shared with you no longer show above your skills.
- e8ab84c: Shared sessions no longer lists a session that two shared Pis both claim to have, as it could not be opened.

## 3.17.0

### Minor Changes

- 0151394: Your agent can propose a session for each item on a whiteboard, which you start with one press. It also sees who works on what, and no longer takes other sessions off an item when it adds one.

### Patch Changes

- 874bceb: Whiteboard: a session's name no longer floats over the other items when its box has no text of its own but holds or is covered by them. The round marker on the box still shows the name.
- 7b73b55: The whiteboard keeps its zoom and position when you switch to another chat and back.

## 3.16.0

### Minor Changes

- Automations: make and edit one yourself on the page, and see how the last three weeks went and what comes next. Try a webhook with an example before you connect a service to it, and see what each call sent. An automation that watches something now passes on only what is new.
- 7831b64: Terminal client: `loom` is now Pi's own screen on top of Pi Roam. It works like Pi in every detail and runs Pi extensions, also ones that replace the editor. Put them in `~/.pi/agent/loom-extensions`, or in the `tui.ts` of a Pi Roam plugin. `/refresh`, `/earlier` and `/status` are gone: long chats load by themselves, and `/session` says where you are.
- 1c7b803: `/release` now follows the pull or merge request it opened in Pi Roam: failed checks, conflicts, reviews and comments come back to the same chat until it is merged. It needs the Automations plugin.
- 2dfd81d: Terminal client: `/login` in a chat, or `loom login`, opens a Pi Roam on another computer through Radius. It uses the sign-in to Radius of your own Pi Roam when that has one. On the computer of your own Pi Roam, `loom` needs no login.
- 07e8662: New Pi Roam plugin **Pipelines**: one page over all your GitLab and GitHub projects, with what needs you, what runs and how long it still takes, and a heat map of the last 28 days for each project. Merge, rebase or rerun from there, or let Pi fix a failed pipeline. It uses your sign-ins to `glab` and `gh`.
- 7ad1830: New skill **`/watch`** for Pi Roam: ask your agent to watch something, such as failed pipelines, labelled issues or alerts. Each new item goes to a helper of its own, which works on it in its own copy of the repo.

### Patch Changes

- 878020b: Cmd+Shift+B (Ctrl+Shift+B on Windows and Linux) now also opens and closes the whiteboard while you type a message.

## 3.15.0

### Minor Changes

- b35db41: In Pi Roam, get notified on your phone and on Mac, Windows and Linux when something new is in your Inbox, or an agent fails or is done. Loom now installs [Pager](https://github.com/IsroilovA/pi-roam-pager) for this. It also works if you open Pi Roam through Radius. It replaces Loom's own notifications for tags, so turn it on once in each browser under **Notifications** in your settings.

## 3.14.0

### Minor Changes

- 61048cd: New Pi Roam plugin **Whiteboard**: put sticky notes, shapes, arrows and frames on one board together with other people and your agent, and see everyone's cursor. Open one with the **Whiteboard** button in a session, or from the sidebar. Ask your agent in the chat to draw on it. Drag a session from the sidebar onto a part of your plan to see there, live, what it is doing.

## 3.13.0

### Minor Changes

- 0db5329: New Pi Roam plugin **Calm sidebar**: Threads gets one line of icons at the top, small group names and more room around each session.
- 0138ea9: New Pi Roam plugin **Private sessions**: keep a session to yourself while you share the rest. Choose **New private session** in the sidebar, or right-click a session and choose **Make private**.

## 3.12.0

### Minor Changes

- 72800b8: New Pi Roam plugin **Automations**: ask your agent to do something every day, at a set time, or when another service calls a webhook. The reports come into the same chat.
- 5d58cfb: Shared sessions: a session on a repository you also work on shows under your own project, in a folder you can close, and your agent can search only the sessions of the project it works in.
- 0eaa226: New Pi Roam plugin **Subscriptions**: see in your sidebar how much of each AI plan you have used and when it starts over. GitHub Copilot and OpenAI Codex also work if you are only signed in to `gh` or `codex`. If you turn it on, chats continue on another Claude account when one hits its limit, never on one that can cost extra.

### Patch Changes

- fa3cc6f: Shared sessions: a session of someone else opens about three times as fast, and its row works as one of your own, with a menu and dragging into a message.

## 3.11.1

### Patch Changes

- 9e17fe8: **Search sessions** finds more: your agent now also searches with other words for the same thing, and in English when you ask in another language.

## 3.11.0

### Minor Changes

- fdc9ae5: Shared sessions: each person is a folder you can close. A closed folder shows when a session in it is working.
- 0ed17ea: New Pi Roam plugin **Search sessions**: ask your agent what you decided or did before, and it searches your earlier sessions in one step. Turn it on under **Plugins**.
- 33d5f85: Terminal client: `loom` tells you when a newer version is out, and `loom update` installs it.

### Patch Changes

- 4fd146c: Shared sessions: errors and settings are shorter, and errors say what to do next.

## 3.10.0

### Minor Changes

- 7f0d703: Terminal client: chat without a Roam project. `loom` in any folder starts a chat at once, `loom --scratch` starts one in a new empty folder, and `/project` makes the folder a project and moves the chat into it. `loom -c` also continues a chat without a project. `/exit` leaves, as `/quit` does.

## 3.9.0

### Minor Changes

- 2f88cc0: Loom for Pi Roam now also installs Threads by Dan Bachelder, which groups the sidebar's sessions by what they need from you. It stays a plugin of its own: if you have it already, nothing changes, and if you remove it, it stays away.

## 3.8.0

### Minor Changes

- 919fcf2: Choose at how many tokens Pi Roam compacts: press Cmd+K and pick "Set auto-compact budget…", or type `/autocompact 400k` in the terminal client. It counts for every session.
- f4efc9f: Loom for Pi Roam is now several plugins, so you can turn each part on or off under Plugins: Loom skills, Extra folders, Split chat, Tag notifications, Shared sessions, Web search, Auto-compact budget and Claude plan billing. All are on after the update, except Shared sessions. Split chats that are open and Inbox items from tags do not carry over.
- 03a7ed1: See the Pi Roam sessions other people share with you: your sidebar has them under Shared sessions, `@` and Cmd+K find their sessions, they open as one of your own, to read and to write in, and your agents can search and read them. It is off until you turn it on under Plugins → Shared sessions.

### Patch Changes

- 0d5fc71: `loom login` tries every link you paste. When a link or the connection fails, `loom` says what to do next and shows the original error.

## 3.7.0

### Minor Changes

- 06f2348: The Loom terminal shows up in herdr's list of agents, working or idle, so herdr can tell you when the agent finishes. When herdr restarts, it opens the same session again.

### Patch Changes

- 78f8483: The `loom` terminal client says which Node Pi Roam needs, instead of crashing when Node is too old.
- f9ad6b2: Pi Roam's Plugins page now shows Loom's real version. It said 2.1.0 for every release after that one.

## 3.6.0

### Minor Changes

- 5272052: In Pi Roam, the folder button in the composer's footer lists your other projects on the same machine, so you can add one with a click. It then asks whether the folder is for this session or for every session in the project. `/add-dir` in the terminal client asks the same, and `/dirs` and `/rm-dir` cover both.

### Patch Changes

- 5272052: In Pi Roam, the button that adds folders to a session is now a folder icon in the composer's footer, next to the computer icon. A number shows how many folders you added.

## 3.5.0

### Minor Changes

- 59941c8: Split chat in Pi Roam opens as many chats as you want: each press of `Ctrl+Space` then `"` or `%` adds a pane. Panes you had open before this update close once; their chats stay in the sidebar.

### Patch Changes

- 65b7788: Split chat in Pi Roam splits the pane you are in. Before, `Ctrl+Space` then `"` in a right-hand pane opened the new chat under the main chat on the left.

## 3.4.0

### Minor Changes

- d284271: In Pi Roam, a message that tags you with `@` waits in your Inbox until you press Done, for up to 30 days. You can also get a notification, on Windows, Linux and Mac.
- 6d5dc7b: The `loom` terminal client installs from npm with `npm install -g @yassimba/loom-tui`, and works with Pi Roam on Windows and Linux too.

## 3.3.0

### Minor Changes

- 99cfb69: The `loom` terminal client follows Pi Roam: it accepted only 1.10.0, and now starts with any version and uses the newest one in the app. With Roam 1.12 its footer shows the cost of the whole session, subagents included, and `/session` shows it for each agent. `/thinking` and Shift+Tab offer only the levels the model has, and a failed run says why in words. Skills, prompt templates and models need Roam 1.12.
- b27a9f2: Split chat in Pi Roam opens existing sessions too: pick one from the list in a new pane, or drag one from the sidebar onto a pane.

## 3.2.0

### Minor Changes

- 3f76132: The terminal client shows subagents. While they work, a tree shows what each is doing, and a list opens one's conversation to follow, steer or stop it. `/agents` also opens the ones that have finished.

### Patch Changes

- 3f76132: The terminal client keeps working through slow and lost connections: folders, skills and queued messages survive, `/new` works after the session was archived elsewhere, and typing `@` no longer closes it when files cannot be searched. `/help` lists every command in a table.

## 3.1.0

### Minor Changes

- cfcbc4e: New skill `feature-sliced-design`: organize a frontend project with Feature-Sliced Design v2.1, from deciding where code belongs to migrating an existing codebase. It is also in the `loom-frontend` role.
- b9734a4: Skills from other authors are up to date again. `security-audit` can now review a single change, such as a branch or a pull request. `diagram-design` draws packet structures and procedure charts, and `impeccable` moves to engine 0.1.56.

## 3.0.0

### Major Changes

- e0d8798: `ponytail`, `i-have-adhd`, `commit` and `write-simply` are now on from the start of every session in Claude Code and Pi, and subagents get all but `i-have-adhd`. A hook in Loom loads them, so the `ponytail` plugin and the two Pi packages are gone. If you installed `ponytail@loom`, run `claude plugin uninstall ponytail@loom`.

### Minor Changes

- d9974d1: New skill `architecture-documentation`: write or update architecture documentation with the arc42 template. For each of the twelve arc42 sections it carries the full arc42 guidance, all practical tips, and the same section from twelve real systems, diagrams included.
- f273ddc: `/setup-loom` offers a speed check for Python with pytest-benchmark, and `/refactor` measures a performance change with pytest-benchmark or hyperfine.
- e0d8798: `blueprint` now designs module boundaries: for a new system it balances the coupling between modules before it draws the change. It no longer writes design and test documents to `docs/design/`. This replaces the `modularity-design` skill, which is gone.
- e0d8798: `cleanup` now runs the `deslop-please` linter when it is installed, and treats module cycles, tangles, leaked fields and shallow modules as findings. If the linter is missing, it offers once to install it.
- 0f1c2a5: `/cleanup` now rewrites docstrings that are unclear, out of date or missing, with `/technical-writing`.
- a3d5895: `/cleanup` now also cleans up names and comments. It gives each concept one name everywhere, renames what does not explain itself, drops filler words, and keeps only the comments that say why. Names that outside code or stored data depend on are reported and left alone. It also finds one concept implemented more than once, even when the copies are written differently, and merges them only when they behave the same in every edge case.
- 4d2e022: New skill `code-interface-design`: it designs a public interface (an SDK, a REST API, a CLI) from the call a caller writes, to cost the caller little cognitive load: few concepts, one verb per action, one rule for cost, and errors that name the next action. It works for callers who are people and for callers who are agents.
- b8f7835: New skill `code-naming-design`: it renames variables, functions, classes and modules so that a person who has never seen the code understands each name at first read. It asks before it renames a name that other packages use, and leaves names in stored data alone.
- e0d8798: `code-review` now reviews on a third axis, Quality: bugs, security, load, missing tests, speed and unneeded code, each finding in plain English with its fix. It can also audit a whole repo or folder. This replaces the `ponytail-review` and `ponytail-audit` skills, which are gone; `ponytail` stays.
- e0d8798: New skill `/deepen`: it rewrites your prompt to ask for a deeper version of the task, done the way a top professional would, with the raw material, methods and independent proof named.
- 2b14fbc: Loom now brings the Figma MCP server, so the agent can read your Figma designs. Sign in with your Figma account the first time you use it.
- 1bcaf88: Choose folders under the Pi Roam composer without sending a chat message. Pi CLI now finds projects by name with `/add-dir`.
- e0d8798: bdd now interviews you instead of writing the tests itself: it brings the situations, you pick each outcome from options, and it writes only your answers as Gherkin.
- c3d819a: `/implement` now builds a ticket that changes a screen with `/impeccable`.
- a132abc: The `e2e-test` skill is now `/irrefutable-proof`. It proves that a change works: it keeps the project's user journeys in `ai-docs/journeys.md`, hands the ones a change affects to a tester that never saw the code and uses the live app as a user would, tries to break each one, and ends with a verdict per journey and a list of surprises. `/e2e-test` is gone.
- 2997b69: Loom now bills a Claude subscription login to the plan in Pi Roam, as it already does in Pi. While the Loom plugin is on, Claude requests go through `@gotgenes/pi-anthropic-auth`; Roam still handles sign-in. Also updates `@gotgenes/pi-anthropic-auth` to 3.9.1.
- de4e7ce: Add a Pi Roam terminal client. Run `loom` in a project folder or `loom -r` to resume a session from Roam. Your first message makes the session, so opening Loom adds nothing to Roam. Tool calls show in the same boxes as in stock Pi. Mermaid diagrams in replies render as colored terminal art. It answers to stock Pi's shortcuts and reads Pi's `keybindings.json`; `/hotkeys` lists them. The footer is Pi's, with Roam's token, cost and context numbers. Messages, the editor and the pickers use your Pi theme, under the Loom banner. It follows Pi's `tuiMode`, so fullscreen works as in Pi. `@path` attaches a file, Ctrl+V attaches copied files and images (also for a session on another machine), and pictures that tools read are drawn in the terminal. `/archive` archives the session you are in and starts a fresh one, and `/restore` brings one back. `/settings`, `/session`, `/export`, `/copy` and `/thinking <level>` work as in Pi. `/resume` also finds sessions by what was said in them. `!command` runs a command in the session's folder and adds its output to your next message; `!!command` keeps it from the agent. Prompt templates, `/compact` with instructions and automatic compaction work, and Escape gives your queued messages back. It also follows Pi's settings for the external editor, padding, suggestions, terminal progress, the `/tree` filter and double Escape. The pickers, prompts and key handling are Pi's own components.
- a9cbac8: Mermaid diagrams in replies now draw as colored character art in OpenCode 2, in place of its own drawing.
- 952f388: New skill `/never-again`: when you correct the agent, it turns the correction into a check that fails the build, as a Semgrep rule of your own or a line in the coding standards.
- 68d0ad0: New skills: `refactor-tests` pushes tests down the test pyramid and brings them up to the rules for their type, `ketchup` catches you up on a chat, and `irrefutable-formal-proof` sets up formal verification for a project with a model checker, a prover, or a verifier that runs on the code such as Kani or CrossHair, keeps it in step with the code, checks a recorded run of the code against a TLA+ model with `everystate`, and draws a TLA+ model or Lean 4 proof as a chart.
- 0be7e0a: Loom installs in OpenCode again: run `opencode plugin add @yassimba/loom`, or `opencode plugin @yassimba/loom` on OpenCode 1. `github:Yassimba/loom` fails there with "git dep preparation failed"; replace it in your `opencode.json`.
- 0699b62: Install Loom from Pi Roam’s Plugins page to use its skills and agent prompt templates.
- db3b188: `/refactor` now redesigns the code as if written from scratch today and aims to leave a maintainer less to hold in mind. It also reviews design principles and hidden state machines, checks the new design before it shows it, and reviews the result again after it applies the changes you approve.
- 0fe83e8: `/refactor` now reviews performance too: it works out the complexity of the heaviest code paths, researches current approaches online for the top five, and proposes the Pareto optimal design across speed, memory, I/O and how much a maintainer must hold in mind.
- e0d8798: `/refactor-tests` now runs mutation testing: it writes or tightens a test for every code change the tests failed to notice, and removes unit tests that notice none.
- 0fe83e8: /refactor opens with a wiring map of features and the files they touch, applies one change at a time on a new branch, rolls back any change that fails the tests or the build, and closes with a before and after map.
- cc31323: Use `/add-dir`, `/dirs` and `/rm-dir` to work across folders in Pi CLI, Pi Roam and the Loom terminal client.
- ea5efb4: Loom now gives agents in Pi Roam web search and page reading, through `pi-web-access`. It appears as an MCP server named `web` in Global, where you can disable or share it. It needs Node 22.19 or newer on PATH and no API key.
- e0d8798: New skill: `security-audit`, Cloudflare's vulnerability review and full audit workflow. It replaces `security-review`, which is removed.
- 799453f: `/setup-loom` now offers the Archi MCP server in a repo that has a `.archimate` model, so the agent can read and change the model that is open in Archi.
- 6524ff0: New skill `/setup-loom`: it checks a repo for the agent setup, git hooks and Python or TypeScript checks that the other skills rely on, explains each missing part, and sets up the ones you pick. `/setup-matt-pocock-skills` now runs it.
- 9bd9df1: `/commit` no longer asks questions or runs the tests before it commits, and it writes the message in everyday words about what changed for users.
- 167b885: Loom now adds split chat to Pi Roam: open a second chat below or beside the current one with `Ctrl+Space` then `"` or `%`, or from the command menu. If you used the separate Split Chat plugin, remove it.
- 68d0ad0: New skill `stitch`: fuzz a library through its API with STITCH++, from writing the harness to triaging crashes and packaging reproducers.
- a48c1a3: `tdd` follows the test pyramid: each test is written at the lowest layer that can prove it, and the work ends on a pyramid check. It also writes property tests, stateful tests and API schema tests in any language, with Hypothesis and Schemathesis as the Python tools.
- 61bfe5d: `/teach` now explains a change or a part of your codebase: what it is, how it works, and why it was built that way, taken from the code and from the commit and pull request history. It gives the short answer first, goes deeper when you ask, and builds each diagram up one part at a time. It no longer runs a course of lessons and quizzes across sessions.
- 68d0ad0: write-readme, write-documentation and update-docstrings are merged into one skill, technical-writing. Call it for docs, READMEs, docstrings and code comments.
- 10dc66f: `/release` now stays with the pull or merge request after it opens it: it fixes failing checks, resolves conflicts, and shows you the review comments so you pick which ones it acts on, until the request is ready to merge. The description is a plain overview of what was added, changed, fixed, removed or broken, followed by a diagram and short steps that show how it works, with no ticket references. It no longer runs lint, type-check and tests itself, or asks before it commits: pre-commit hooks and CI do the checking.
- 68d0ad0: Add unslop, which cuts AI tells from any writing. technical-writing now finishes with it, and commit and release write their messages and requests by technical-writing's rules.

### Patch Changes

- 913ed4f: The Loom skills now install from claude.ai. The claude.ai sync skipped them because the two extensions kept their own `plugin.json`; their manifests now live in the marketplace.
- e0d8798: `modularity-review` works again: it now ships the Balanced Coupling reference it tells the agent to read, and it writes its output to a folder named after today's date.
- db3b188: `/refactor` no longer reviews tests. It still reviews general simplification, dependencies, patterns and types.
- e0d8798: `refactor-tests` finds test shortcuts (mocks, fixed sleeps, retries, raised timeouts) with the landmines Oxlint plugin, and names the two packages it installs: `oxlint` and `@interfere/landmines`.
- b20d2cb: `/technical-writing` now draws a diagram as ASCII art with boxes where Mermaid does not render, such as in a docstring.

## 2.1.0

### Minor Changes

- 35436c3: New skill `/reframe`, from pstack: it teaches you the expert terms for what you are building and rewrites your description with them.
- 1a0125f: `/cleanup` now also looks for custom code that a package or the platform already provides, needless wrappers, deep nesting, type casts and restating comments.

## 2.0.0

### Major Changes

- 7bc189b: Loom 2 replaces Loom 1.x and is not compatible with it. The old plugins and Pi packages are gone: uninstall them and install `loom`, or the roles you want, as the README describes.

### Minor Changes

- In Pi, Loom now loads eight packages from other authors at exact versions: subagents, web search, fuzzy file search, file rewind, autoresearch, ponytail mode, the ADHD-friendly reply mode and Claude subscription billing. The `i-have-adhd` skill is available in every host.

## 0.1.0

### Minor Changes

- 262ab01: Loom is rebuilt from scratch. One repo now installs the same skills, subagents, MCP servers, hooks and extensions in Claude Code, Copilot, Codex, Pi and OpenCode.
