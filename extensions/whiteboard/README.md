# Whiteboard

A shared whiteboard with sticky notes, shapes, arrows and frames. People and your agent draw on it at the same time.
[See how to use it](https://yassimba.github.io/loom/guides/pi-roam/#draw-together-on-a-whiteboard).

**Agent Graph**, in the sidebar, is a live map of [what all your agents are doing](https://yassimba.github.io/loom/guides/pi-roam/#see-what-your-agents-are-doing).

## How it is made

[Excalidraw](https://github.com/excalidraw/excalidraw) draws the board. To update it, change both versions in `build-excalidraw.mjs` and run `npm run build -w whiteboard`. This writes `vendor/`, so don't edit that folder.

[React Flow](https://reactflow.dev) draws Agent Graph. The idea comes from Agent Graph in [I need to Pi](https://github.com/forktheseguys/i-need-to-pi).
