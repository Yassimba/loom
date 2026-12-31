# @yassimba/pi-loom-mermaid

## 0.12.1

### Patch Changes

- b0064a0: Loom adds less text to each chat, so it uses fewer tokens.
- d4cc3e7: C4 diagrams show a description or technology that is given by name, such as `$descr="…"`. The tooltip of a click function no longer becomes a link.

## 0.12.0

### Minor Changes

- a9cbac8: Mermaid diagrams in replies now draw as colored character art in OpenCode 2, in place of its own drawing.

### Patch Changes

- ad3dcaf: Diagrams are easier to read: when two sources point at the same two end boxes with labelled edges, one source moves to the far side so no edges cross, two labels no longer stack one over the other, text is no longer cut with "…" when the diagram has room, sequence message labels keep clear of the lifelines, a chain that fans into a subgraph sits level with the fan, a self-loop label sits next to its loop, an empty circle draws as a start or end marker, and quadrant chart labels lose their stray quotes.
