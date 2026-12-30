# Whiteboard

A shared whiteboard with sticky notes, shapes, arrows and frames. People and your agent draw on it at the same time.

[Draw together on a whiteboard](https://yassimba.github.io/loom/guides/pi-roam/#draw-together-on-a-whiteboard) has the steps.

## How it is made

[Excalidraw](https://github.com/excalidraw/excalidraw) draws the board. `npm run build -w whiteboard` packs it into `vendor/`; to update it, change `VERSION` in `build-excalidraw.mjs` first. Don't edit `vendor/`.

- `src/elements.ts` turns what the agent says into Excalidraw's elements, and back.
- `store.ts` keeps one row per element. `sync.ts` sends a page's changes there and takes in the others'.
- `live.ts` and `presence.ts` carry cursors, selections and the laser, which are never stored.
- `picture.ts` draws the board for the agent, in a page that has it open.
- `sessions-layer.tsx` draws the sessions that work on an item over it. The item stores their ids alone: each page reads their names and status as its own person.
- `owners.tsx` gives each person who made one of them a color. It asks as the page's own person, so sessions of another Pi work too.
- `start-panel.tsx` shows the sessions an agent proposes: an item's `task`. `start.ts` makes them on the server, as the person who presses.
- `asking.ts` knows which sessions wait for this person, for the markers and for `waiting-list.tsx`.
- `open-board.tsx` has the ways to a board: the button, the key, `Cmd+K` and the list in the sidebar.
