# Whiteboard

A shared whiteboard with sticky notes, shapes, arrows and frames. People and your agent draw on it at the same time.
[See how to use it](https://yassimba.github.io/loom/guides/pi-roam/#draw-together-on-a-whiteboard).

## How it is made

[Excalidraw](https://github.com/excalidraw/excalidraw) draws the board. To update it, change both versions in `build-excalidraw.mjs` and run `npm run build -w whiteboard`. This writes `vendor/`, so don't edit that folder.
