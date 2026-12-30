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
- Type in **Find a file** to find any file of the project. Enter opens the first.

### Read a change

- **Symbols** lists the functions, classes and types that changed, for JavaScript and
  TypeScript. Click one to see only its lines. **Lines** shows the whole diff.
- Click a line number to pick a line, and Shift-click another to pick all lines
  between them. On a phone, tap the first and the last line. Then ask a question, or
  just press **Explain**. The answer comes under the lines and stays out of the chat.
- Point at a word, or click it, to see its type, its definition and where it is used.
  This needs a language server in the project or on the machine, for TypeScript,
  JavaScript, Python, Go or Rust. For Python it takes ty, basedpyright or pyright, in
  that order. If there is none, a click shows how to install it.

### Change a file

Press the pencil on an uncommitted file to edit it in its diff, and ⌘S or Ctrl+S to
save. If the file changed meanwhile, nothing is written until you choose. What you did
not save is gone when you reload the page.

To comment on a change, use Pi Roam's own pane **Changes**.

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

Only people who may message the agent can use what `helper.ts` offers. It touches no
file outside the repository.
