# Beads

The issues you keep with [beads_rust](https://github.com/Dicklesworthstone/beads_rust) (`br`): what is ready, a chat for each with one press, and which chat works on what.

[Work from your beads](https://yassimba.github.io/loom/guides/pi-roam/#work-from-your-beads) has the steps.

## How it works

- `br` holds everything. The plugin keeps no copy, so a change in a terminal shows within seconds.
- `src/br.ts` runs `br` and reads its answers. `server.ts` does so only in the folders of Pi's projects, and only for an owner of this Pi.
- An open page asks every 4 seconds. `src/folders.ts` then looks whether the files in `.beads` changed, and `br` runs only if they did.
- A bead belongs to a chat when its assignee is `pi-<id of the chat>`. `src/actor.ts` is the one place that knows this. `br` ignores `BEADS_ACTOR`, so `worker.ts` tells each agent to pass that name with `--actor`.
- `worker.ts` adds its text to the prompt only where there is a `.beads` folder.
- `src/program.ts` installs `br` from its GitHub release, at a fixed version whose checksums are in that file.
- `list.tsx` is the page, with `board.tsx` and `graph.tsx` as its other views. `src/moves.ts` says what each drag on the board means.
- [React Flow](https://reactflow.dev) draws the map and [dagre](https://github.com/dagrejs/dagre) lays it out, both through `src/graph.ts`.
- `workers.tsx` shows who works on a bead, and takes the chats that are dropped on one. `br` keeps the first as the assignee and the others as labels, both as `pi-<session id>`.
- `tui.ts` is the part in `loom`. It uses the same server as the page.

It does not touch the beads of `bd`, the Go version, which are in Dolt.

## Test it

`npm test` needs `br` for the test of the page, and skips that test without it. `node test/install.ts` installs it as the page does. CI runs both on Linux and Windows. To keep pictures of the page, set `BEADS_SHOTS` to a folder.
