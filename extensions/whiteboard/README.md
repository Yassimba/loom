# Whiteboard

A shared whiteboard with sticky notes, shapes, arrows and frames. People and your agent draw on it at the same time.

[Draw together on a whiteboard](https://yassimba.github.io/loom/guides/pi-roam/#draw-together-on-a-whiteboard) has the steps.

It also has **Agent Graph**, a live map of [what all your agents are doing](https://yassimba.github.io/loom/guides/pi-roam/#see-what-your-agents-are-doing).

## How it is made

[Excalidraw](https://github.com/excalidraw/excalidraw) draws the board. `npm run build -w whiteboard` packs it into `vendor/`; to update it, change both versions in `build-excalidraw.mjs` first. Don't edit `vendor/`.

- `src/elements.ts` knows Excalidraw's elements: what the agent reads of them, and which sessions work on one. Pages load it.
- `src/drawing.ts` turns what the agent says into elements. Excalidraw's own code wraps the words and attaches the arrows. Only the agent loads it, as it is 140 KB.
- `store.ts` keeps one row per element. `sync.ts` sends a page's changes there and takes in the others'.
- `live.ts` and `presence.ts` carry cursors, selections and the laser, which are never stored.
- `picture.ts` draws the board for the agent, in a page that has it open.
- `sessions-layer.tsx` draws the sessions that work on an item over it. The item stores their ids alone: each page reads their names and status as its own person.
- `owners.tsx` gives each person who made one of them a color. It asks as the page's own person, so sessions of another Pi work too.
- `start-panel.tsx` shows the sessions an agent proposes: an item's `task`. `start.ts` makes them on the server, as the person who presses.
- `asking.ts` knows which sessions wait for this person, for the markers and for `waiting-list.tsx`.
- `open-board.tsx` has the ways to a board: the button, the key, `Cmd+K` and the list in the sidebar.
- `agent-graph/` is Agent Graph. [React Flow](https://reactflow.dev) draws it; `nodes.ts` says what is on it and where. It stores nothing: Pi reports what each agent does. The idea comes from Agent Graph in [I need to Pi](https://github.com/forktheseguys/i-need-to-pi).
