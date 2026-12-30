# How to use Loom in Pi Roam

Pi Roam is an app where people and agents work together in sessions. Loom adds
skills, agent prompts, a second chat, Inbox items for messages that tag you, a
button that adds folders, and the sessions other people share with you. It also
installs [Threads](#group-your-sessions), which groups your sessions, and
[Pager](#get-notifications), which notifies you on your phone and computers.

## Install it

In Roam, open **Plugins → Add plugin** and paste this source:

```text
git:github.com/Yassimba/loom
```

Click **Look up**, then **Install**. In the settings of Global, turn on
**Home folder skills** and **Home folder templates**.

If you have the `pi-roam` command, you can install from a terminal instead:

```bash
pi-roam plugin install git:github.com/Yassimba/loom
```

## Choose the parts you want

Loom is several plugins. All are on after you install it, except **Search
sessions** and **Shared sessions**. To turn one on or off, open **Plugins** and
use its switch. Everyone who uses this Pi Roam gets the same parts.

| Plugin              | What it does                                                    |
| ------------------- | --------------------------------------------------------------- |
| Loom skills         | Gives your agent ready-made instructions for common tasks       |
| Extra folders       | Lets your agent use other projects and folders                  |
| Split chat          | Shows several chats next to each other                          |
| Tags in your Inbox  | Puts messages that tag you in your Inbox                        |
| Search sessions     | Lets your agent search all your sessions                        |
| Shared sessions     | Shows the sessions other people share with you                  |
| Private sessions    | Keeps a session to yourself while you share the rest            |
| Notifications through Radius | Lets you turn on notifications if you use Radius       |
| Subscriptions       | Shows how much of your AI plans you have used                   |
| Automations         | Lets your agent start work by itself, on time or by webhook     |
| Calm sidebar        | Gives the Threads sidebar more room                             |
| Pipelines           | Shows what runs, failed and needs you in GitLab and GitHub      |
| Whiteboard          | Gives people and your agent one board to draw on together       |
| Web search          | Lets your agents search the web and read web pages              |
| Auto-compact budget | Lets you choose how long a chat may get before Pi summarises it |
| Claude plan billing | Counts requests toward your Claude plan, not as extra usage     |

After you turn off **Web search**, also remove the MCP server **web** from the
settings of **Global**.

## Start a skill

Type `@` and pick a skill.

To use the instructions of a Loom subagent, type `/loom-` and pick one. Roam
inserts them into the current chat as a prompt and starts no subagent.

Loom's hooks, CLI extensions and other MCP servers do not work in Pi Roam.
Web search does: Loom adds it as an MCP server named `web` in Global.

## Know what Loom changes

While **Loom skills** is on, Loom links its skills and prompts into `~/.config/pi/skills/loom`
and `~/.config/pi/prompts/loom-*.md` on the server machine. Other sessions
and apps that read those folders can see them too. Turn off **Loom skills**
to remove the links. Remote machines do not get these files.

While **Claude plan billing** is on, Loom sends the requests of a Claude subscription through
[`@gotgenes/pi-anthropic-auth`](https://github.com/gotgenes/pi-anthropic-auth),
so they bill to the plan, not to extra usage. Roam still handles sign-in.

## Open more chats

**Split chat** opens another chat in the same session view. Press
`Ctrl+Space` then `"` to open it below, or `Ctrl+Space` then `%` to open it on
the right. Both are also in the command menu. Zooming a pane hides the sidebar
and title bar.

Each press opens one more pane. The first goes beside or below the main chat.
Later ones on the right share the space of the first right pane, and later ones
below share the space of the main chat. Drag a tab or a divider to rearrange
them.

The new pane starts a new session, or opens an existing one:

- Pick a session from the list below the message box. It shows the named
  sessions of the same project, the newest first.
- Drag any session from the sidebar onto the pane. If a chat is already open
  there, drop it on **Open here** at the top to replace that chat. Dropped
  lower down, it becomes a mention in your message.

## See who tagged you

When someone tags you with `@` in a session, the message appears in your
Inbox. Select **Open message** to go to it, or **Done** to clear it. It also
goes away after 30 days, or when the session is archived.

You get an item only for sessions you have access to. Tags by agents don't
count.

## Get notifications

Loom also installs [Pager](https://github.com/IsroilovA/pi-roam-pager) by IsroilovA.
It notifies your phone and your computers, also while Roam is closed:

| Notification         | When                                                  | At first |
| -------------------- | ----------------------------------------------------- | -------- |
| Needs you            | Something new is in your Inbox, such as a tag         | On       |
| Failed               | An agent you wrote to failed                          | On       |
| Sent you a message   | You asked an agent to tell you something              | On       |
| Finished             | An agent is done with what you asked                  | Off      |

To be told once when the agent is done, press the bell beside **Send**.

Turn it on for each device:

1. Open Roam in a browser: Chrome, Edge, Firefox or Safari. Roam's own app can't
   show notifications, so do this in a browser also if you use the app.
2. If you open Roam through Radius, go to your settings, open **Notifications through
   Radius** and select **Open Pi in its own tab**. Do the next steps in that tab.
   Without Radius, the address must start with `https://`, for example through
   [Tailscale Serve](https://tailscale.com/kb/1312/serve), or be `localhost`.
3. On an iPhone or iPad, add the page to your Home Screen from the **Share** menu,
   and open it from there.
4. In your settings, open **Notifications** and turn on **Notifications on this
   device**. Select **Send a test** to try it.

You get nothing about a session that you are looking at. Messages show on your lock
screen, unless you turn off **Show previews**.

Pager is a plugin of its own, like [Threads](#group-your-sessions): Loom installs it
once, and it stays away if you remove it.

## Find something from an earlier session

First turn on **Search sessions** under **Plugins**. Then ask your agent, for
example: "what did we decide about the cable model?"

It searches the sessions on this Pi Roam that you may open. If you own this Pi
Roam, it searches your archived sessions too. If someone else asks in a session
you share, it searches the ones they may open. Everyone who can open your session
can read what your agent finds there.

Ask in any language. It matches words, not meaning, so your agent thinks of the
words you may have used, in English and in your own language. If it finds
nothing, give it a word you remember from that session. Pi Roam saves messages
for search only while a session is open, so opening an old session once can
help.

It reads Pi Roam's own saved messages. An update of Pi Roam can change how they
are saved. Your agent then tells you that it can't search until Loom is updated.

## See what others share with you

First turn on **Shared sessions** under **Plugins**. It is off by default,
because it signs in to other Pi Roams as you and changes how Pi Roam's page
loads sessions. If the page stops working after an update of Pi Roam, turn it
off.

When someone shares their Pi Roam with you through Radius, your sidebar gets the
group **Shared sessions**. You need to be signed in to Radius, under **Global →
Radius**.

- Open it to see a folder for each person, with their sessions by project. Select
  a folder to close it. A closed folder shows when a session in it is working.
  **Offline** means their Pi Roam cannot be reached now.
- Select a session to open it here, as one of your own: read along, write to its
  agent, and open its files. What you may do there is what they gave you.
- Press Cmd+K, or Ctrl+K on Windows and Linux, and type the name of a session, a
  project or a person.
- Type `@` in a message and pick one under **Shared sessions**. Your agent then
  reads that session. You can also ask in your own words: "what did Orson decide
  about the cable model?"

In the **Projects** tab, someone's session on a repository you also have as a
project shows under your own project. There it has a **Shared sessions** folder of
its own, which you can close. The **Threads** tab keeps everyone's sessions in one
group.

This goes by the git remote `origin`, so your folders can have different names.
The other person does not need Loom. Your agent knows it too: ask "did anyone
else work on the parser in this project?"

Two kinds of sessions stay in the group at the bottom:

- One in a git worktree, or in a folder inside a repository. It only moves if the
  other sessions in the same project are all on one repository.
- One on a fork, because its `origin` is another repository.

If the name of a person is wrong, tell your agent what to call them.

Only the owner of a Pi Roam sees the sessions shared with them. Agents read them
only while they answer a message the owner wrote. After a subagent reports back,
ask again. Everyone who can open your session can read what the agent writes
there, and sees the name of a session you mention.

The agent of a shared session works on their machine, with their models. Your
plugins and settings stay yours: only the session comes over.

Search finds only what the other Pi Roam has indexed, which it does while a
session is open there.

## Keep a session to yourself

New sessions are shared with everyone who has a role in the project or in the
whole Pi Roam. To keep one to yourself:

- **Start one:** choose **New private session** in the sidebar. It starts in the
  project you have open, and nobody else ever sees it.
- **Hide one you have:** right-click it and choose **Make private**. Anyone who
  has it open loses it at once. **Share again** brings it back for them.

Both are also under Cmd+K, or Ctrl+K on Windows and Linux. The **Threads** tab
does not know which sessions are private, so there the menu always has both. A
lock above the message box tells you that the open session is private.

Admins of the project or of the whole Pi Roam can still open a private session,
and so can people you add under **Share**. Only the chat is private: others can
still see the files and commits it makes. An agent in a session you share runs on
the same computer, so do not count on this to keep passwords safe.

## See how much of your plans is left

**Subscriptions** adds a row of logos to the bottom of your sidebar, one for each
model provider you are signed in to. The circle around a logo fills up as you use
the plan. A yellow number means you will probably run out before the limit starts
over. A red one means you have reached it.

- Hover over a logo to see its limits. Click it to see everything.
- **Fable only**, or another model's name, is an extra limit for that model.
- To hide the row, press Cmd+K, or Ctrl+K on Windows and Linux, and choose
  **Show or hide subscriptions in the sidebar**. One small circle stays.

It works with GitHub Copilot, Anthropic, OpenAI Codex, OpenCode Go, Radius, xAI,
OpenRouter, DeepSeek and Moonshot AI. Only an owner of this Pi Roam sees the row.
Agents can read the limits of the providers their session may use.

GitHub Copilot and OpenAI Codex also show up without a sign-in in Pi Roam, if you
are signed in to their command-line tools on the machine Pi Roam runs on:

| To see         | Run             |
| -------------- | --------------- |
| GitHub Copilot | `gh auth login` |
| OpenAI Codex   | `codex login`   |

**Sign in with ChatGPT** in Pi Roam does not report usage. It has only a link to
ChatGPT's usage page, until Codex has the numbers.

### Use several accounts of one provider

Add the provider again under **Global** and sign in with the other account. The
accounts share one logo. Its circle shows the account of the chat you are in, or
else the fullest one. Hover over it to see them all.
**In use** marks the account of that chat.

Claude and Codex accounts go by their email, which only owners see. To use
another name, rename the model provider in Pi Roam.

### Switch Claude accounts automatically

If you have several Claude accounts, a chat can go on by itself when one runs
out. Open **Your preferences → Preferences** and turn on **Switch Claude accounts
automatically**. It counts for everyone who uses this Pi Roam, and only an owner can
change it.

The chat then moves to the account with the most room, and a line in the chat
says so. It takes the whole conversation along, so leave it off if your accounts
must stay apart, such as one for work and one of your own.

It never moves to an account that can cost extra: Anthropic has to say that extra
usage is off for it. The setting names the accounts it skips.

## Let work start by itself

Ask your agent, for example:

- "Every morning at 8, give me the news about batteries."
- "Remind me at 5 to call Ann."
- "When CI fails, tell me why."

The agent sets it up in that session and tells you when it runs. The reports come
into the same chat.

You can also open **Automations** in the sidebar and select **New automation**.
Write what the agent should do and choose when. It gets a chat of its own, in the
project you pick under **More options**.

**Automations** lists all of them: first those whose last run failed, then what runs
next. The cells beside each show the last three weeks and the coming one. Green is
done, and stronger when there were more runs. Gray found nothing new, a cross is a
failure, and an outline is planned. Point at a cell for the numbers.

Select one to edit it, pause it, start it now, or try a failed run again. To ask an
agent about one, type `@` and its name.

- **On time:** Roam must be running. If it was off, the automation runs once when
  Roam is back. If the last run is still going, the next one is skipped.
- **By webhook:** another service starts it by sending a `POST` to its address. The
  JSON it sends goes to your agent along with the task, so let the task say what to
  do with it: "Look into the failed build in the data." Each call can bring up to
  100 KB. Anyone with the address can start the automation, so keep it secret.
  Services on the internet can reach it if you are signed in to Radius and
  **Remote access** is on, under **Global → Radius**. Loom then opens a public
  address for webhooks only: your Pi Roam and its sign-in page stay private. You
  see it under **Port forwards** as "Automations: webhooks", and it closes with
  the last webhook automation. Calls that come while Roam is off are lost, unless
  the service sends them again.
- **Try a webhook:** its page shows the address and an example. Change the JSON to what
  your service sends and select **Send example**, or **Copy as curl** to send it from a
  terminal. The example goes through the same address as real calls, and the agent does
  the task for real. **Data** under a run shows what it was called with, and the next
  example starts from the last call. You can also ask your agent to try it. When you add
  the address to GitHub, the page says **Connected**.
- **Only when there is news:** the agent can add a command that looks first, and lists
  what needs work. The agent only gets the lines that are new since the last time. With
  none, no model runs and you pay nothing.
- **Both at once:** a schedule can also have a webhook, under **More options**. A call
  then only means "look now", and the schedule finds what calls missed, also after your
  computer slept.

### Have it watch something

Ask your agent in the right project, for example:

- "Watch GitLab and fix my failed pipelines."
- "Watch the issues with the label `agent` and open a draft pull request for each."

It works for anything a command can list. The `/watch` skill sets it up: it shows you
what it finds today and asks what to work on. Each new item then goes to a helper of its
own, on its own branch and in its own copy of the repo. You review what comes out.

A run works with the same tools and rights as your agent has in that session, also
while you are away. A webhook can bring in words from strangers. The agent is told
not to follow them, but nothing enforces that. For webhooks strangers can fill, such
as new issues in a public repository, use a session that can do little harm.

Archiving the session stops its automations.

## See your pipelines and merge requests

Select **Pipelines** in the sidebar. The page shows, over all projects you
added to Pi that come from GitLab or GitHub:

1. **Needs you:** your merge requests and pull requests that failed, have conflicts
   or can be merged, reviews people ask you for, and broken main branches in your
   projects. Each has one button for the next step. In red is the job that failed.
2. **Running:** what runs now, and how long it still takes. The time comes from the
   last run that passed.
3. **Projects:** a line for each project and a cell for each of the last 28 days, or 7
   on a phone. Green is a day where all passed, light red one where some runs failed,
   and dark red one where at least half did. Beside the name is how many changes are
   open, and the main branch if it is broken.

Select a line to see its pipeline, from left to right: a column for each stage and a block
for each job. The lines between them are solid where the pipeline has been, move where it
runs now, and are dotted where it did not get to. The log of the job that failed is open
below it, with its errors in red. Select another job to see its log.
Select a cell for the runs of that day, or a project for everything that is open in it.

- **Fix** starts a chat in the project, with the log. Pi finds the cause and
  asks you before it pushes.
- **Merge** asks you first. You can also merge all updates of a bot such as Renovate
  that passed, in one go: select the project.
- Only projects you added to Pi and can push to have a line. Your changes in another
  project are not here: add that project to Pi first. If its folder holds several
  repositories, add each of them.
- Press `/` to search projects, changes and people.

### Connect GitLab and GitHub

The page asks you to connect each GitLab and GitHub that your projects come from:

1. Select **Create a token**. It opens the page of the site where you create one, with
   the name and the permissions filled in.
2. Paste the token in Pi and select **Connect**.

Pi keeps the token encrypted on the computer it runs on. When the token ends, the page
asks for a new one. If projects of a GitHub organization with single sign-on are missing,
select **Configure SSO** beside the token on GitHub and authorize that organization.

If a site needs a proxy, set `HTTPS_PROXY` to its `http://` address in your shell's
startup file.

It finds your projects by the git remotes in the folders around the projects you added
to Pi. If you added `~/projects/work/app`, it looks in all of `~/projects`. At the
bottom, the page says which sites it did not read. Select that line to see why.

Only an owner of this Pi Roam sees the page, as it can do what you can do on those
sites.

## Work from your beads

If you keep your issues with [beads_rust](https://github.com/Dicklesworthstone/beads_rust) (`br`),
select **Beads** in the sidebar. If you have no beads yet, press `Cmd+K` and select **Open Beads**.
The page shows the beads of all your projects on this computer:

1. **Needs you:** beads with the label `human`, where an agent asks you something. Write your
   answer and select **Answer**: the label goes, and an agent can take the bead again.
2. **In progress:** what is worked on, and by which chats. See [below](#who-works-on-what).
3. **Ready:** what nothing holds back, the most urgent first.
4. **Blocked**, **Later** and **Closed** open when you select them. **Closed** goes back a week.

At the top you choose how to see them:

- **List** is the one above.
- **Board** has a column for each of these groups. Drag a card to **In progress** to start a
  chat on it, to **Closed** to close it, or back to **Ready** to release or reopen it. While
  you drag, the columns that can take the card light up.
- **Graph** shows what waits for what. The first column waits for no other bead, and an arrow
  goes to what waits for it. A green dot means ready, and yellow that it needs you. Select a bead to see its whole chain. Beads without arrows are left out. The parts
  of an epic get no arrow to it: open the epic to see them.

In every view:

- **Start** makes a chat in the project, claims the bead for it and has the agent begin. The
  agent closes the bead when its work is done and checked. If it can't finish, it says in a
  comment what is left.
- Select a bead to read it. Under **⋯** you can comment, edit, close or **Release** it: that
  last one takes it from whoever works on it, for example when its chat is gone.
- Beside a chat, select **+** and **Beads** for those of its project. Open a bead there to
  give it to the chat you are in: **⋯**, then **Start in this chat**.
- Type `@` in a message to name a bead. The agent then gets its text.
- In the terminal, `/beads` lists them and starts a chat, and `/bead` shows the one of this chat.

### Who works on what

Every bead shows the chats on it, in all three views. A blue marker that turns is at work, a
red one failed, and a hollow one rests. Select it to open the chat.

- An agent puts its own chat on a bead before it starts, also when you ask for the work
  without naming the bead.
- Drag a chat from the sidebar onto a bead to put it there yourself. This tells the chat
  nothing. To take it off, open the bead and select **×** behind its name.
- Ask an agent "which sessions work on what? Put them on the beads". It compares the names
  and last answers of the chats it can see with your open beads.

A bead can have several chats. `br` keeps the first as its assignee, and the others as labels
that start with `pi-`.

If `br` is not on your computer, select **Install** on the page. That works on macOS, Linux and
Windows, though not on Windows for ARM. If a project has no
beads yet, choose it at the top and select **Set up beads**. The page never commits: share your beads by committing
`.beads`. Beads of `bd`, the Go version, are not shown.

## Draw together on a whiteboard

Every session has a **Whiteboard** button at the top right. Press it to open the
session's whiteboard beside the chat, and press it again to close it. A green dot
on it means that someone else has the board open. The key is `Cmd+Shift+B`, or
`Ctrl+Shift+B` on Windows and Linux.

- **Whiteboards** at the top of the sidebar lists the boards of all your sessions.
  **New whiteboard** makes one with a chat of its own.
- You can also press `Cmd+K` and type "whiteboard", or ask your agent: "put our
  plan on a whiteboard".

Everyone who can open the session can draw on the board at the same time. You see
their cursors and what they select. Select someone's picture at the top to follow
their view.

- The tools are on the left: sticky notes, text, shapes, arrows, pen, frames,
  images and a laser pointer. Hover over one to see its key, such as **N** for a
  sticky note.
- An arrow stays attached to what it points at. A frame takes along what is in it.
- Undo takes back your own changes, not those of others.
- **☰** saves the board as an image or a file, and searches it.

To see which sessions work on what, draw your plan or architecture and drag a
session from the sidebar onto a part of it. It shows there as a round marker with
its initials. A ring turns around it while it works, **!** means that it needs you
or failed, and a green dot is a new answer. Hover over it for its name. **×** takes
it off the board, and the session goes on. Click it to open the session. Someone without access to a session
sees only a lock.

The color says whose session it is: yours are blue, and each other person has a color
of their own. Hover over a session of someone else to see their name too. A gray one
was started by an agent, not by a person.

You can also drag in a session from **Shared sessions**. Others on the board see a
lock for it, because the session is shared only with you.

**To check** at the top right lists the sessions on the board that need you,
failed or have a new answer, the longest wait first. Click one to open it.

To see little robots instead of markers, choose **☰ → Robots**. They type while they
work and wave when they need you. Only you see them so.

Your agent can put sessions on the board too: "put @Payments on Checkout". Or ask it
"who works on what?".

To start new sessions from the board:

1. Ask your agent: "start a session for each of these four".
2. At the bottom right of the board, open a task to read or change it.
3. Press **Start 4 sessions**. **Discard** deletes the tasks and keeps the items.

Each session appears on its item and tells your agent when it is done or stuck.

To have your agent work on the board, ask in the chat: "add the risks to the
whiteboard". It finds the session's board by itself. It also knows which part you
are looking at and what you selected, so you can say "make this one blue".

To see the board, the agent opens it beside the chat. When nobody has the session
open, it reads the items, which leaves out what is on images and in pen drawings.

Anyone who may only look at the session can watch the board, not draw on it.

## Compact sooner

Pi Roam summarises earlier messages when a model's context is almost full. On
a model with a large context that is late, and long sessions cost more. You can
set a budget instead:

1. Press Cmd+K, or Ctrl+K on Windows and Linux.
2. Type `autocompact` and choose **Set auto-compact budget…**.
3. Type a number of tokens such as `400k` and press Enter.

In the terminal client, type `/autocompact 400k`. `/autocompact` alone shows
the budget, and `/autocompact default` removes it.

The budget counts for every session and subagent. Models with a smaller context
keep Pi's default. Pi starts the summary about 33k tokens early and works on
meanwhile; at the budget it waits for the summary.

## Group your sessions

Loom also installs [Threads](https://github.com/dbachelder/pi-roam-threads) by
Dan Bachelder. It groups the sidebar's sessions by what they need from you.

Threads is a plugin of its own under **Plugins**, with its own updates. Loom
installs it once: if you remove it, it stays away, and if you had it already,
Loom leaves yours alone. It comes from GitHub, so without a connection Loom
tries again the next time Pi Roam starts.

**Calm sidebar** gives Threads more room: one line of icons at the top, small group
names, and space around each session. Hover over an icon to see what it is. For
Threads' own look, turn off **Calm sidebar** under **Plugins**.

If you remove Loom, Threads stays. Remove it under **Plugins** too.

## Use Pi Roam in the terminal

The Loom terminal client is a separate program. First
[install it and sign in](https://github.com/Yassimba/loom/blob/main/tui/README.md#install).
Then `loom` starts a session and `loom -r` picks an existing one.

In a pane of [herdr](https://herdr.dev) 0.9.2 or newer, `loom` shows in the list
of agents, so herdr can tell you when the agent finishes. After herdr restarts,
it opens the same session again.

## Add another folder

[How to work in more than one folder](add-folders.md) has the steps.
