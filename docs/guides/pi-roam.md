# How to use Loom in Pi Roam

Loom adds skills and plugins to Pi Roam, the app where people and agents work
together in sessions.

On Windows and Linux, press `Ctrl` where this page says `Cmd`.

## Install it

1. In Pi Roam, open **Plugins → Add plugin** and paste this source:

    ```text
    git:github.com/Yassimba/loom
    ```

2. Select **Look up**, then **Install**.
3. In the settings of **Global**, turn on **Home folder skills** and **Home folder
   templates**.

To install from a terminal instead of steps 1 and 2:

```bash
pi-roam plugin install git:github.com/Yassimba/loom
```

## Choose the parts you want

Every part is on after you install Loom. Turn one off under **Plugins**. This
changes it for everyone who uses this Pi Roam.

| Plugin                       | What it does                                                      |
| ---------------------------- | ----------------------------------------------------------------- |
| Loom guide                   | Shows what you can do with Loom and what is new                   |
| Loom skills                  | Gives your agent instructions for common tasks, and has ADHD mode |
| Extra folders                | Lets your agent use other projects and folders                    |
| Split and zoom anything      | Splits and zooms any pane, and shows chats next to each other     |
| Inbox tags and notifications | Tells you when someone tags you or an agent needs you             |
| Search and shared sessions   | Searches sessions, shows shared ones and keeps some private       |
| Subscriptions                | Shows how much of your AI plans you have used                     |
| System resources             | Shows how busy the computer is that Pi runs on                    |
| Automations                  | Starts work on a schedule or when another service calls           |
| Loom theme                   | Gives Pi a calm look and the Threads sidebar more room            |
| Pipelines                    | Shows what runs, failed and needs you in GitLab and GitHub        |
| Whiteboard                   | Gives you a shared board and a live map of your agents            |
| Web search                   | Lets your agent search the web and read web pages                 |
| GenUI                        | Lets your agent answer with cards, such as forms and charts       |
| Code view                    | Shows code in a chat, and helps you read and edit what changed    |
| Projections                  | Draws the systems in your code, and how a change reshapes them    |
| Annotate anything            | Lets you comment on any part of a chat, for Pi or someone else    |
| Image strip                  | Shows the images your agents looked at, in the chat               |
| Line count                   | Lets your agent count lines of code                               |
| RTK                          | Shortens command output, to use fewer tokens                      |
| Auto-compact budget          | Lets you choose when Pi summarises a long chat                    |
| Claude plan billing          | Counts requests toward your Claude plan, not as extra usage       |

If you turn off **Web search**, also remove the MCP server **web** in the settings
of **Global**.

## Learn what Loom can do

Open **Loom guide** in the sidebar.

- **Start here** has three things to try. Each one opens a new chat, most with the
  message filled in. Nothing is sent until you press Send. Once it works, the
  guide ticks it off.
- **More you can do**, below that, sorts everything by what you want to do.
- **What's new** shows the biggest changes after an update, and what changed in every
  version since 3.0.0.

After an update, the sidebar shows how many changes you have not seen yet. A line
under the message box of a new chat names one. **Dismiss** removes both.

### Update Loom

When a new version of Loom is out, the owner of this Pi sees **Loom 3.21.0 is out**
under the message box of a new chat, and **Update** in the sidebar. While Pi is open
in a browser, the guide looks for a new version every 10 minutes.

1. Press **What's in it** to read what changes, or **Later** to hide the line until
   the version after this one.
2. Press **Update**. You can keep working, and agents that work go on.
3. The guide opens **What's new** when it is done.

Nobody else can update Loom. They see what is new after the owner updated.

The guide only looks if you installed Loom from GitHub without a fixed version, as in
[Install it](#install-it). It reads the version and the changelog from GitHub, and
sends nothing about you or your Pi.

You can turn off Loom guide under **Plugins**. This changes it for everyone who
uses this Pi Roam.

## Start a skill

Type `/` at the start of a message and pick a skill. Elsewhere in a message, type
`@`.

Type `/write-like-you-talk` with a text or a file to have Pi rewrite it the way you'd
tell a friend.

Type `/loom-` to pick the instructions of a Loom subagent. Pi Roam adds them to
your chat. It does not start a subagent.

Loom's hooks, CLI extensions and other MCP servers do not work in Pi Roam.

## Know what Loom changes

- **Loom skills** links its files into `~/.config/pi/skills/loom` and
  `~/.config/pi/prompts` on the server machine. Other apps that read those
  folders see them too. Turn the plugin off to remove the links. Remote machines
  don't get these files.
- **Claude plan billing** sends requests of a Claude subscription through
  [`@gotgenes/pi-anthropic-auth`](https://github.com/gotgenes/pi-anthropic-auth).

## Open more chats

| To                                    | Press                  |
| ------------------------------------- | ---------------------- |
| Open a chat below                     | `Ctrl+Space`, then `"` |
| Open a chat on the right              | `Ctrl+Space`, then `%` |
| Give a pane the whole window, or undo | `Cmd+;`, then `Z`     |

The first two use `Ctrl` on a Mac too. You can also find all three with `Cmd+K`.
If a key does nothing in an HTML widget or file, click outside its content first.

The new pane starts a new session. To open an existing one, pick it below the
message box, or drag it from the sidebar onto the pane. If the pane already shows a
chat, drop it on **Open here** at the top. Anywhere else, it becomes a mention in
your message.

Drag a tab or a divider to rearrange the panes.

## See who tagged you

When someone tags you with `@` in a session you can open, the message appears in
your Inbox. Select **Open message** to go to it, or **Done** to clear it. It also
disappears after 30 days, or when the session is archived. Tags by agents don't
count.

Capitals don't matter: a typed `@anna` becomes a mention of Anna. A first name alone works if nobody else in
the session has it.

A message that starts with someone's name turns on chat mode, so it goes to the
people and not to Pi. To send it to Pi, turn chat mode off again. It also turns off
when you remove the mention.

## Get notifications

Loom notifies you of what is new in your Inbox, such as a tag or a question from an
agent. While you look at a session, you only hear of its tags.

**On the computer Pi runs on**, the owner gets them without any setup while Pi runs.
Linux needs `notify-send`.

**On a phone or another computer**, turn them on once. They also come while Pi Roam
is closed.

1. Open Pi Roam in Chrome, Edge, Firefox or Safari. The address must be `localhost`
   or start with `https://`. You get such an address with Radius or
   [Tailscale Serve](https://tailscale.com/kb/1312/serve).
2. If you use Radius, open **Notifications** in your settings and select **Open Pi
   in its own tab**. Continue in that tab.
3. On an iPhone or iPad, choose **Share → Add to Home Screen** and open Pi Roam from
   there. This needs version 18.4 or newer.
4. In your settings, open **Notifications** and turn on **Notify me on this
   device**. Select **Send a test** to try it.

Notifications can show on your lock screen. They travel encrypted through your
browser's maker, such as Google or Apple.

### Choose what notifies you

Open **Notifications** in your settings:

| Choice          | You hear of                                          |
| --------------- | ---------------------------------------------------- |
| Everything      | Your Inbox, and every agent you wrote to that is done |
| When I'm needed | Your Inbox. This is the default                      |
| Nothing         | Only what you press the bell for                     |

- **One answer:** press the bell beside **Send** to hear when the agent is done or
  failed.
- **Mute a chat or project:** choose **Mute…** in its **⋯** menu. Tags still reach
  you.
- **Pause everything:** press `Cmd+K` and type `pause`. Questions and tags wait in
  your Inbox. You don't get their notifications later.
- **Stop them on the computer Pi runs on:** turn off **Notify me on the computer Pi
  runs on**.
- **Change the sound on that computer:** choose one under **Sound**, or under **Sound
  when someone tags you**. Phones and browsers use their own sound.

### Fix a problem

- **No sound on a Mac:** open **System Settings → Notifications → Script Editor** and
  turn on the sound. For a browser, do this for that browser.
- **Every notification comes twice:** remove **Pager** under **Plugins**. Loom used to
  install it.

## Find something from an earlier session

Ask your agent, for example: "What did we decide about the cable model?"

It searches the messages in the sessions you can open. If you own this Pi Roam,
it also searches your archived sessions. It can't find tool output or file changes.

Everyone who can open your session can read what your agent finds.

If it finds nothing:

- Give it a word you remember. It matches words, not meaning.
- Open the old session once, then ask again. Pi Roam saves messages for search
  only while a session is open.

## See what others share with you

When someone shares their Pi Roam with you through Radius, their sessions appear
in your sidebar under **Shared sessions**. Only the owner of this Pi Roam sees
them.

1. Sign in under **Global → Radius**.
2. Open **Shared sessions** and select a session.

You can read it, write to its agent and open its files, as far as the other
person allows. Its agent runs on their machine and uses their models.

To find a session by name, project or person, press `Cmd+K`.

To let your agent read one, type `@` and pick it. You can also ask: "What did
Orson decide about the cable model?" Three things to know:

- Your agent can read shared sessions only while it answers your message. If a
  subagent reported back in between, ask again.
- Everyone who can open your session can read what your agent writes about them.
- If a person has the wrong name, tell your agent the right one.

In the **Projects** tab, a session on the same git repository as your project
appears under that project. Forks stay under **Shared sessions**, and so do most
worktrees and folders inside a repository.

The plugin signs in to other Pi Roams as you. To stop that, turn off **Search and
shared sessions** under **Plugins**. Do the same if Pi Roam's page stops working
after an update.

## Keep a session to yourself

Everyone with a role in the project or in the whole Pi Roam can see new sessions.
To keep one to yourself:

- **Start one.** Choose **New private session** in the sidebar.
- **Hide one.** Right-click a session and choose **Make private**. To undo, choose
  **Share again**.

A lock above the message box shows that a session is private.

Private does not mean secret:

- Admins, and people you add under **Share**, can still open the session.
- Others can still see the files and commits it makes.
- Agents in your shared sessions run on the same computer, so don't rely on this to
  protect passwords.

## See how much of your plans is left

**Subscriptions** shows a ring at the bottom of the sidebar for each model provider
you are signed in to. The ring fills up as you use the plan. Orange means you will
probably run out before the limit resets. Red means you have reached it.

- Hover over a ring to see its limits and when they reset. A model's name, such as
  **Fable only**, is an extra limit for that model.
- To hide the rings, press `Cmd+K` and choose **Show or hide subscriptions in the
  sidebar**. One small circle stays.

Only an owner of this Pi Roam sees the rings. Agents can read the limits of the
providers they use.

It works with GitHub Copilot, Anthropic, OpenAI Codex, OpenCode Go, Radius, xAI,
OpenRouter, DeepSeek and Moonshot AI. For two of them you can also sign in on the
machine Pi Roam runs on:

| To see         | Run             |
| -------------- | --------------- |
| GitHub Copilot | `gh auth login` |
| OpenAI Codex   | `codex login`   |

**Sign in with ChatGPT** does not report usage. It only links to ChatGPT's usage page.

### Use several accounts of one provider

Add the provider again under **Global** and sign in with the other account. The
accounts share one ring. It shows the account of the open chat, or else the fullest
one. Hover over it to see them all.

Claude and Codex accounts are named by email, which only owners see. To change a
name, rename the model provider.

### Switch Claude accounts automatically

A chat can move to another Claude account when one runs out. An owner turns this on
for everyone: open **Your preferences → Preferences** and turn on **Switch Claude
accounts automatically**.

The whole conversation moves to the account with the most room. Leave this off if
accounts must stay apart, such as work and private.

It only moves to accounts where Anthropic reports that extra usage is off, so a move
can't cost extra. The setting lists the accounts it skips.

## See how busy the computer is

**System resources** shows three small bars under the message field: CPU, memory and disk. A
bar turns red at 95%.

Hover over the bars to see how full each one is, the three programs that take the most CPU
and the most memory, and how fast the network is. Orange starts at 85%. The graphs show the
CPU and the downloads of the last three minutes. The disk is the one that holds your home
folder.

It shows the computer that Pi Roam runs on, also when a session works on another machine. It
works on macOS, Windows and Linux. Only an owner of this Pi Roam sees it, and not on a phone.
It measures more often while you look at the details, and stops when the page is not visible.

## Let work start by itself

Ask your agent, for example:

- "Every morning at 8, give me the news about batteries."
- "Remind me at 5 to call Ann."
- "When CI fails, tell me why."

The reports come into the same chat. Archiving the session stops its automations.

You can also open **Automations** in the sidebar and select **New automation**. It
gets its own chat, in the project you pick under **More options**.

**Automations** lists all of them, failed ones first. Select one to edit it, pause it,
start it now or retry it. The cells show past and planned runs. Hover over one for
details.

### Run on a schedule

Pi Roam must be running. If it was off, the automation runs once when Pi Roam is
back. If the last run is still going, the next one is skipped.

To save tokens, the agent can add a command that checks for news first. Without news,
no model runs and you pay nothing.

### Run when another service calls

A webhook automation has an address. Another service starts it with a `POST` to that
address. Your agent gets the JSON it sends, up to 100 KB, so say in the task what to
do with it.

- **Keep the address secret.** Anyone who has it can start the automation.
- **For calls from the internet**, sign in to Radius and turn on **Remote access**
  under **Global → Radius**. Loom then opens a public address for webhooks only. The
  rest of your Pi Roam stays private.
- **Calls are lost while Pi Roam is off**, unless the service sends them again. To
  catch up, add a schedule and a webhook to one automation, under **More options**.
- **To try it**, change the example on the automation's page and select **Send
  example** or **Copy as curl**. The agent does the task for real.

### Have it watch something

Ask your agent in the right project, for example:

- "Watch GitLab and fix my failed pipelines."
- "Watch the issues with the label `agent` and open a draft pull request for each."

The `/watch` skill shows what it finds today and asks what to work on. Each new item
goes to a subagent with its own branch and copy of the repo. You review the result.

Runs have the same rights as your agent in that session, also while you are away. A
webhook can contain text from strangers. The agent is told not to follow it, but
nothing enforces that. For such webhooks, use a session that can do little harm.

## See your pipelines and merge requests

Select **Pipelines** in the sidebar. It covers the projects you added to Pi that come
from GitLab or GitHub:

1. **Needs you:** your merge requests and pull requests that failed, have conflicts or
   can be merged, reviews people ask you for, and broken main branches. Each has a
   button for the next step.
2. **Running:** what runs now, and an estimate of how long it still takes.
3. **Projects:** the last 28 days of each project, or 7 on a phone. Green means all
   runs passed, light red that some failed, and dark red that at least half failed.

Select a line to see its pipeline and the log of the failed job. Select a day for its
runs, or a project for everything open in it.

- **Fix** starts a chat with the log. Pi finds the cause and asks before it pushes.
- **Merge** asks you first. To merge all passed updates of a bot such as Renovate,
  select the project.
- Press `/` to search projects, changes and people.

Only an owner of this Pi Roam sees the page.

### Connect GitLab and GitHub

1. Select **Create a token**. The site opens with the name and permissions filled in.
2. Paste the token in Pi and select **Connect**.

Pi stores the token encrypted on its computer, and asks for a new one when it expires.

If a project is missing:

- Add it to Pi, and check that you can push to it. If a folder holds several
  repositories, add each of them.
- If its GitHub organization uses single sign-on, select **Configure SSO** beside the
  token on GitHub.
- If the bottom of the page says it can't reach a site, check your internet or VPN.

Behind a proxy, set `HTTPS_PROXY` to its `http://` address in your shell's startup file.

## See the images your agents look at

**Image strip** shows the screenshots and other images that your agent looked at, under the
line of the work they belong to. The newest come first, and **+9** shows the rest. An image
from a subagent carries its name.

Select an image to see it full size. The arrow keys or the row of small images at the bottom
go through all images of that work.

Images that a script of the agent looked at show once the script has ended. Scripts that ran
before you had Image strip show only the images that they gave to the agent.

## Read what changed

Select **+** beside the tabs, then **Changed files**, or press `Cmd+O` or `Ctrl+O`. While
you read a change, you can:

- Drag over line numbers to pick lines. On a phone, tap the first and the last.
- Select **Explain** to have the lines explained, or type a question and select **Ask**.
- Type a comment and select **Comment**. **Send** gives all your comments to the agent.
- Select **Read** to mark the file as read and open the next one.

[More about Code view](https://github.com/Yassimba/loom/blob/main/extensions/code-view/README.md)

## See what a change does to the whole

**Projections** draws the systems in your code, such as packages, CI jobs, the database and
the API. Ask "what does this branch do to our packages?", or select **+** beside the tabs,
then **Projections**. Each drawing has a tab, which says how much your branch adds (**+**),
removes (**−**) and changes (**~**) there.

- The first time, select **Install** to get the program that makes the drawings.
- A drawing that runs code of your project waits until you select **Run**.

[More about Projections](https://github.com/Yassimba/loom/blob/main/extensions/projections/README.md)

## Work from your beads

Beads are issues that [beads_rust](https://github.com/Dicklesworthstone/beads_rust)
(`br`) keeps in your repository. Select **Beads** in the sidebar, or press `Cmd+K` and
select **Open Beads**, to see those of all your projects:

1. **Needs you:** an agent asks you something, waits for your permission or failed. The
   sidebar shows how many there are. Write your answer and select **Answer**: the agent
   gets it and goes on. If no chat in Pi has the bead, your answer waits in its comments.
   For permission or a failure, open the chat.
2. **In progress:** beads that someone works on.
3. **Stalled:** beads in progress that nobody changed for a day, and no chat works on.
   **Resume** tells the bead's chat to go on, or starts a new chat if it has none.
4. **Chats without a bead:** chats that work or have a new answer. Select **+** to put one
   on a bead, or on a new one.
5. **Ready:** beads that can start, the most urgent first. A green dot marks those that
   became ready while you looked.
6. **Blocked**, **Later** and **Closed**: select one to open it. **Closed** shows the
   last week.

Only an owner of this Pi Roam sees them.

To set up:

- If `br` is missing, select **Install** on the page. This does not work on Windows for
  ARM.
- If a project has no beads yet, choose it at the top and select **Add a .beads folder**.
- To share your beads, commit `.beads`. The page never commits.

Beads of `bd`, the Go version, are not shown.

### Use a bead

- **Start** makes a chat that claims the bead and works on it. The agent closes the bead
  when the work is done and checked. Otherwise it comments what is left.
- Select a bead to open it. You see the start of its text and what it waits for. Closed
  parts, design, notes and comments are folded.
- **⋯** on an open bead lets you comment, edit or close it, or copy its id. **Release**
  takes it away from whoever works on it.
- To open beads beside a chat, select **+**, then **Beads**. **⋯ → Start in this chat**
  gives one to that chat.
- Type `@` to name a bead in a message.
- In the terminal client, `/beads` lists them and `/bead` shows the one of this chat.

At the top you can change the view:

- **Board** has a column for each group. Drag a card to **In progress** to start it, to
  **Closed** to close it, or to **Ready** to release or reopen it.
- **Graph** draws an arrow to each bead that waits for another. Select a bead to see its
  chain. It leaves out beads without arrows. Open an epic to see its parts.

### Who works on what

Each bead shows its chats as circles with initials. A blue one with a ring works, **!**
failed and **?** waits for your permission. Select a circle to open the chat. Open the
bead to see the names of its chats and their subagents.

Pi can't see what a Claude Code or Codex in a terminal does. Such a bead shows only who
has it.

- Agents put their own chat on a bead before they start.
- To add a chat yourself, drag it from the sidebar onto a bead. This does not tell the
  chat. To remove it, open the bead and select **×** behind its name.
- To add them all, ask an agent: "Which sessions work on what? Put them on the beads."

### Talk about beads in a chat

While **GenUI** is on, your agent can show live beads in its answer. Ask, for example:

- "Where is the login bead?"
- "What can start?"
- "How far is the epic?"
- "What should I do next?"

Select a bead to open it. Hover over it for its priority, its id and what it waits for.

## Draw together on a whiteboard

Press **Whiteboard** at the top right of a session, or `Cmd+Shift+B`, to open its board
beside the chat. **Whiteboards** in the sidebar lists the boards of all your sessions.

Everyone who can write in the session can draw at the same time. People who can only read
it can watch. Select someone's picture at the top to follow their view.

- Hover over a tool to see its key, such as **N** for a sticky note.
- Undo takes back only your own changes.
- **☰** saves the board as an image or a file, and searches it.
- The button at the top right gives the board the whole window. Press it again to go back.

Your agent can draw too: "Put our plan on a whiteboard." It knows what you selected, so
you can say "make this one blue". It can only see images and pen drawings while someone
has the session open.

### See which sessions work on what

Drag a session from the sidebar onto a part of your drawing, or ask your agent: "Put
@Payments on Checkout."

| Marker          | Meaning                          |
| --------------- | -------------------------------- |
| A turning ring  | It works                         |
| **!**           | It needs you, or failed          |
| A green dot     | It has a new answer              |
| A lock          | You can't open this session      |
| Blue            | Your session                     |
| Another color   | Someone else's session           |
| Gray            | Started by an agent              |

Hover over a marker for details, or click it to open the session. **×** takes it off the
board. The session goes on.

To see robots instead of markers, choose **☰ → Robots**. They type while they work and
wave when they need you. Only you see them this way.

At the top right, select the count, such as **3 to check**, to list the sessions that
need you, failed or have a new answer.

### Start sessions from the board

1. Ask your agent: "Start a session for each of these four."
2. At the bottom right of the board, open a task to read or change it.
3. Press **Start 4 sessions**, or **Discard** to delete the tasks.

Each session appears on its item. It tells your agent when it is done or stuck.

## Get answers you can use

Your agent can answer with a card, such as a form, a table, a chart or a checklist. It
does so when a card is clearer than text. You can also ask:

- "Compare these three as a card."
- "Make me a packing list I can tick off."
- "What would it cost per month? Let me change the number of seats."
- "Show my commits per weekday and hour as a heat map."
- "Take a screenshot of the page and show me what is wrong."

Changing a card costs nothing. Only a button that answers sends a message. Your changes
stay in the same browser.

There are 12 kinds of charts, such as heat maps, treemaps, flows and gauges. In most of them
you can click a part, and the rest of the card can follow your choice.

A screenshot has numbered notes. Click a note and its place in the picture lights up, or the
other way around. **Larger** opens the picture with its numbers.

To turn cards off for a project, open its settings and turn off **Draw cards** under
**GenUI**. If you have the plugin **Cards** by Howaboua, turn that one off, because GenUI
replaces it.

A plugin can [add its own components](https://github.com/Yassimba/loom/blob/main/extensions/genui/README.md#add-your-own-components).

## Get answers shaped for ADHD

With **ADHD mode**, your agent puts the next action first, numbers the steps and leaves
out tangents.

| For            | In Pi Roam                                                                       | In the terminal client                 |
| -------------- | -------------------------------------------------------------------------------- | -------------------------------------- |
| This chat      | Press the brain beside **Send**                                                  | `/adhd on` or `/adhd off`              |
| Every new chat | Click your name, open **Preferences** and switch **ADHD mode in new chats**      | `/adhd always` or `/adhd always off`   |

You can also press `Cmd+K` and choose **Always use ADHD mode**. That turns it on in the
open chat and in every new one. **Stop always using ADHD mode** leaves the open chat as
it is.

Everyone in a chat gets the same answers.

## Compact sooner

A long chat costs more, because the model reads it again for every answer. Pi Roam
summarises the older messages only when a chat is almost full. To do it sooner:

1. Press `Cmd+K`.
2. Type `autocompact` and choose **Set auto-compact budget…**.
3. Type a number of tokens, such as `400k`, and press Enter.

This applies to every session and subagent. Models with a smaller limit keep Pi's
default.

In the terminal client, type `/autocompact 400k`. To undo it, type
`/autocompact default`.

## Group your sessions

Loom also installs [Threads](https://github.com/dbachelder/pi-roam-threads) by Dan
Bachelder. It groups the sidebar's sessions by what they need from you.

It is a separate plugin. If you remove Threads, Loom does not install it again. If you
remove Loom, Threads stays.

**Loom theme** changes how Threads and the rest of Pi look. For their own look, turn it
off under **Plugins**.

### Go back to your chat

Click ← at the top of Home, Plugins or settings. It opens the last chat you had open in this
tab. Without one, it opens your chats.

### Open the sidebar on a phone

Tap ☰ at the bottom left, under the message box, or swipe to the right in the chat.

### Find your way in a long chat

The strip at the right of a chat is its scroll bar. It covers the whole chat, with a mark for:

- each message you wrote
- each message where you tag someone, as an outlined **@**
- each message where someone tags you, as a filled yellow **@**. Tags by agents don't count.
- commits and pushes by your agent
- the first time a pull or merge request comes up, in the color of its state if you have Threads
- cards
- pictures you sent or your agent looked at, as a small dot
- errors, and answers that someone stopped
- where Pi summarised the chat
- a new day, or a pause of more than an hour, as a thin line

Point at a mark to see what it is, and click it to go there. Drag the strip to scroll. If you
go to a part that Pi hasn't loaded yet, Pi loads it when you click or let go.

Marks show roughly how far down the chat something is. Marks that would overlap move apart. On a
computer, a narrow chat has no strip.

On a phone, the strip shows while you scroll. Tap near a mark to go there, or drag along the
strip. A label beside your finger says which mark you are at.

### Choose a model

Loom theme also changes the model picker under the message box. Its button shows the model
and, as signal bars, how much it thinks. Click it to open the picker.

- **Favorites:** point at a model and click its star.
- **Accounts:** each account has a button on the left. Accounts with the same name get a
  number, oldest first. Rename one in its settings to see that name instead.
- **Thinking:** each model remembers the level you last used with it.

On a phone, a sheet with your favorites slides up. Tap a model or a thinking level to pick it,
or swipe down to close the sheet. **All models** has the search, the other models and the stars.

Your stars and levels are the same on every device.

## Annotate anything

Comment on a few words, a whole message or picture, or one part of a card, chart or diagram.
Your comment goes to Pi, or to someone you tag. **Annotate anything** is based on
[pi-roam-cite](https://github.com/dbachelder/pi-roam-cite) by Dan Bachelder.

1. Select text and press **Annotate**. On a phone, press and hold to select.
2. Write your comment:
   - **For Pi:** press **Add**. The comment waits in the message box, so you can add more before
     you send. It can also be empty.
   - **For someone else:** type `@` and pick a person who can open the chat. The button then
     says **Send to** with their name. Press it, and your comment appears in the chat right away,
     with what you picked quoted above it.

Pi doesn't answer a comment for someone else, unless you tag `@Pi` too. Pi does read it when you
write to Pi next.

For a whole answer or someone's message, press the pen at it. At people's messages, the pen shows
when you point at them. For anything else, such as a bar, a table cell or a box, point at it and
press **Annotate**. On a phone, tap it. The path above the comment shows what you picked: press a
step to pick a bigger part.

`Cmd+Option+M` (`Ctrl+Alt+M`) annotates the selected text. If nothing is selected, it annotates what you
point at, or else the last answer.

Click a comment in the message box to change or remove it. You can't annotate HTML widgets. On a
phone, you also can't annotate pictures, or the buttons and fields of a card.

## Use Pi Roam in the terminal

[Install the Loom terminal client and sign in](https://github.com/Yassimba/loom/blob/main/tui/README.md#install).
`loom` starts a session, and `loom -r` picks an existing one.

In [herdr](https://herdr.dev) 0.9.2 or newer, `loom` appears in the list of agents. Herdr
can then tell you when the agent finishes.

## Add another folder

See [How to work in more than one folder](add-folders.md).
