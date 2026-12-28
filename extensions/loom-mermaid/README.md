# loom-mermaid

Draws the Mermaid diagrams in a reply as colored character art, in the
terminal. It also tells the agent to use a diagram when one is clearer than
text. It works in Pi, the Loom terminal client, Claude Code and OpenCode 2.

```
┌─────┐    ┌─────┐    ╔═══════╗
│ Old ├───▶│ New ├───▶║ Ship? ║
└─────┘    └─────┘    ╚═══════╝
```

## Install

### Loom terminal client

Built in. The [Loom terminal client](../../tui/README.md) draws diagrams in streamed replies and history without changing the Roam agent prompt.

### Pi

Requires Node.js 22.6 or newer.

1. Install the package:

   ```bash
   pi install npm:@yassimba/pi-loom-mermaid
   ```

2. Turn off Pi's own Mermaid drawing, so that this one can draw. Set
   `markdown.mermaid` to `"off"` in `~/.pi/agent/settings.json`:

   ```json
   { "markdown": { "mermaid": "off" } }
   ```

3. Run `/reload` in Pi.

If you installed [Loom](https://github.com/Yassimba/loom) in Pi, you already
have it. Do steps 2 and 3 only.

### Claude Code

```bash
claude plugin marketplace add Yassimba/loom
claude plugin install loom-mermaid@loom
```

While a reply streams, the diagram grows in a band above the prompt. It moves
into the transcript when its block closes.

### OpenCode 2

```bash
opencode plugin add @yassimba/pi-loom-mermaid
```

It replaces OpenCode's own Mermaid drawing. If you installed
[Loom](https://github.com/Yassimba/loom) in OpenCode 2, you already have it.

OpenCode 1 has no way for a plugin to draw in a reply, so it shows the code.

## Use

Ask for a diagram: "Explain this code with a Mermaid diagram." You can also
paste a Mermaid block yourself.

To show changes, add a marker after a box:

| Marker      | Means   |
| ----------- | ------- |
| `:::red`    | Removed |
| `:::orange` | Changed |
| `:::green`  | Added   |

A `classDef` line sets your own border color. Text and backgrounds keep the
colors of your terminal theme.

A diagram that is too wide for the terminal shows as its code. Widen the
terminal, or ask for smaller diagrams.

## Supported diagrams

Any other kind shows as its code.

| Diagram                   | Opening line                                                           |
| ------------------------- | ---------------------------------------------------------------------- |
| Flowchart, with subgraphs | `flowchart`, `graph`                                                   |
| Sequence                  | `sequenceDiagram`                                                      |
| State                     | `stateDiagram-v2`, `stateDiagram`                                      |
| Class                     | `classDiagram`                                                         |
| Entity relationship       | `erDiagram`                                                            |
| Requirement               | `requirementDiagram`                                                   |
| C4                        | `C4Context`, `C4Container`, `C4Component`, `C4Dynamic`, `C4Deployment` |
| Architecture              | `architecture-beta`                                                    |
| Mindmap                   | `mindmap`                                                              |
| Timeline                  | `timeline`                                                             |
| Git graph                 | `gitGraph`                                                             |
| Gantt                     | `gantt`                                                                |
| User journey              | `journey`                                                              |
| Kanban                    | `kanban`                                                               |
| Pie                       | `pie`                                                                  |
| Quadrant chart            | `quadrantChart`                                                        |
| XY chart, bars and lines  | `xychart-beta`                                                         |

`<br/>` in a box label starts a new line.

## License

MIT
