# Projections

A Pi Roam plugin that draws the systems in your code: packages, CI jobs, databases,
APIs and more. It also draws how a change reshapes them. The drawings come from
[Projections](https://github.com/githubnext/projections) by GitHub Next.

## In the chat

Ask "what does this branch do to our packages?" or "how do the jobs in CI depend on
each other?". With **GenUI** on, your agent answers with a card that holds the drawing.
Click its title to open it beside the chat.

Ask "what does this branch change?" to get all drawings in one card, a tab each. Each tab
says how much changed: **+** is added, **−** is removed and **~** is changed. The card opens
at the first drawing found to have changed.

While your agent works, the plugin draws what your branch changes, so that it opens in under
a second. That takes your computer a few seconds of work after a message, and only if the
code changed. Drawings that run your code are never drawn ahead. If the code changed since the
last drawing, you see that one while **Updating…** shows, and then the new one.

## Beside the chat

Select **+** beside the tabs, then **Projections**. It has the same tabs, for every drawing of
the project, those that the project defines itself first. The menu below the tabs says what to show:

- **Branch** shows everything since the branch started.
- **Uncommitted** shows what is not committed yet.
- **Now** shows the code as it is, so the tabs have no numbers.
- The round arrow draws it again.

To make your own drawings, see
[Projections' guide](https://github.com/githubnext/projections#readme). The plugin draws those
too, also with a renderer of your own. The last tab, **Not ready yet**, has the ones that can't
be drawn, and why.

Click a part of a drawing to read more about it, under the drawing or beside it.

## Drawings that run code

Some drawings run code of the project, or programs that it names. They start only after you
press **Run**, and their tab has no numbers until then. Your agent can't press it, and can't read what
such a drawing holds. A finished drawing shows again without asking, until the code changes.

## The program

The plugin needs Projections 0.15.0 or newer. If you don't have it, the card offers to
install it, a download of 60 to 70 MB. It checks the download, and puts it in
`~/.local/share/loom`. An older Projections that you have stays as it is. On Windows,
the plugin can't install it.

## For developers

- A drawing is one HTML page that Projections writes. The plugin keeps the last 40 on the
  machine, in `~/.local/share/loom/drawings`, for all chats.
- `frame.ts` serves an empty page that is sealed off from Pi and from the network. The
  drawing goes in there.
- `src/page.ts` adds a few style rules to each page, so that the title and the buttons of
  Projections share one bar, and the details of a clicked part don't cover the drawing. If a
  newer Projections renames its parts, these rules stop working, so after an update look at a
  comparison and click a part of it.
- `src/bridge.ts` has the messages between Pi and the drawing: Projections'
  [embedding bridge](https://github.com/githubnext/projections/blob/main/docs/contracts/embedding-bridge.md).
- The numbers in the tabs come from the JSON that Projections prints with the page
  (`factsIn` in `src/drawings.ts`). The same JSON tells whether a new page shows anything else.
- To move to a newer Projections, change `VERSION` and the checksums in `src/program.ts`.
