# loom-mermaid

Draws the Mermaid diagrams in a reply in your terminal. It also tells the
agent to use a diagram where one is clearer than text.

```
┌─────┐    ┌─────┐    ╔═══════╗
│ Old ├───▶│ New ├───▶║ Ship? ║
└─────┘    └─────┘    ╚═══════╝
```

## Install

### Loom terminal client

Built into the [Loom terminal client](../../tui/README.md). Here the agent is
not told to use diagrams, so ask for them.

### Pi

Requires Node.js 22.6 or newer.

1. Install the package:

   ```bash
   pi install npm:@yassimba/pi-loom-mermaid
   ```

2. Turn off Pi's own Mermaid drawing in `~/.pi/agent/settings.json`:

   ```json
   { "markdown": { "mermaid": "off" } }
   ```

3. Run `/reload` in Pi.

[Loom](https://github.com/Yassimba/loom) already includes it. If you have Loom
in Pi, skip step 1.

### Claude Code

```bash
claude plugin marketplace add Yassimba/loom
claude plugin install loom-mermaid@loom
```

While a reply streams, its diagram grows above the prompt. When the diagram is
finished, it moves into the reply.

### OpenCode 2

```bash
opencode plugin add @yassimba/pi-loom-mermaid
```

[Loom](https://github.com/Yassimba/loom) already includes it.

OpenCode 1 can't draw diagrams and shows their code.

## Use

Ask for a diagram: "Explain this code with a Mermaid diagram."

To show changes, add a marker after a box:

| Marker      | Means   |
| ----------- | ------- |
| `:::red`    | Removed |
| `:::orange` | Changed |
| `:::green`  | Added   |

For another border color, use `classDef`. Text and backgrounds keep the colors
of your terminal theme.

A diagram that is too wide shows as its code. Widen the terminal, or ask for a
smaller diagram.

## Supported diagrams

Other diagrams show as their code.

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
