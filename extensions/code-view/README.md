# Code view

A Pi Roam plugin to read code while you chat.

## In the chat

Ask "how does the login look?" or "what did you change in it?". With **GenUI** on,
your agent answers with a card that shows the lines or the diff. Click the file
name to open it beside the chat.

The card reads the file when you look at it. If the code changed since, you see the
new code.

## Changed files

Open the pane **Changed files** with **+** beside the tabs, or press ⌘O or Ctrl+O.

- **Uncommitted** shows what is not committed yet. **Branch** shows everything
  since the base branch.
- Files stand under their folder, and the folder with the most important file
  comes first. Tests, docs, generated and deleted files are grey.
- Your agent's model then works out in what order to read the files. A dot on the
  sort button says that its order is ready. Click the button to use it, and again
  to sort from A to Z. This works for 3 to 200 changed files.
- Press the circle beside a file once you have read it. If its change becomes another
  one, the file is unread again.
- **All files in the project** at the bottom lists every file that git does not ignore.
- Type in **Find a file** to find any file of the project. Enter opens the first.

The pane shows the folder that your agent works in. Your agent is told to
move the chat along when it starts in another git worktree, so this pane and
**Changes** follow. If it forgets, ask it to set its location to the worktree.

### Read a change

- **Symbols** lists the functions, classes and types that changed, for JavaScript and
  TypeScript. Click one to see only its lines. **Lines** shows the whole diff. **Side
  by side** puts the old lines beside the new ones, once the pane is wide enough.
- Drag over line numbers to pick lines, or click the first and Shift-click the last. On
  a phone, tap the first and the last, or tap one and drag its number.
- Press **Explain**, or type a question and press **Ask**. The answer comes under the
  lines and stays out of the chat.
- Or type a comment and press **Comment**. Comments wait under their lines until you
  press **Send**, and your agent then gets them as one message. They are the comments of
  Pi Roam's own pane **Changes**, which shows them too.
- **Read** in the toolbar marks the file as read and opens the next unread one.
- Point at a word, or click it, to see its type, its definition and where it is used.
  This needs a language server in the project or on the machine, for TypeScript,
  JavaScript, Python, Go or Rust. For Python it takes ty, basedpyright or pyright, in
  that order. If there is none, a click shows how to install it.

### Change a file

Press the pencil on an uncommitted file to edit it in its diff, and ⌘S or Ctrl+S to
save. If the file changed meanwhile, nothing is written until you choose. What you did
not save is gone when you reload the page.

## On a phone

The toolbar is at the bottom, near your thumb. Long lines wrap, so you only scroll
down. The keyboard stays away until you tap the text field.

## What it costs

The reading order and **Explain** use the model of the chat, and count in its usage.
The order is made once for each new change, only while the pane is open and your agent
is done. It sends at most 60,000 characters of the diff.

## For developers

| Part                     | Does                                                          |
| ------------------------ | ------------------------------------------------------------- |
| `src/`                   | The logic, without Pi Roam: order, rows, symbols, prompts     |
| `worker.ts`, `helper.ts` | What runs where the agent works: asks, saves, looks up types  |
| `ask.ts`                 | Asks the model outside the chat                               |
| `lsp.ts`                 | Starts language servers, and stops them after 10 idle minutes |
| `opened-file.tsx`        | One file in the pane                                          |
| `lines.tsx`              | The lines, and picking them with a mouse, finger or keyboard  |
| `comments.tsx`           | Comments of Pi Roam's own review, under their lines           |

Only people who may message the agent can use what `helper.ts` offers. It touches no
file outside the repository.
