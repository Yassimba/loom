# Loom theme

A calm look for Pi Roam, in light and dark. To go back to Pi's own look, turn it off under **Plugins**. If you
have **Facelift** or **Framelift** from I need to Pi, turn those off first: this plugin replaces both.

| To change                                             | Edit                                    |
| ----------------------------------------------------- | --------------------------------------- |
| Colors, fonts and text sizes                          | `colors.css`                            |
| Frame, tabs, corners, spacing and link color          | `layout.css`                            |
| Icons                                                 | `icons.ts`                              |
| Buttons in the title bar                              | `bar.tsx`                               |
| The Apps list beside a chat                           | `launcher.tsx`, `apps.module.css`       |
| Dragging, archiving and unread marks in the sidebar   | `drag.tsx`, `archive.tsx`, `unread.tsx` |
| The sidebar of Threads                                | `threads.css`, `threads.tsx`            |
| Swiping a chat to archive it                          | `swipe.ts`, `row-swipe.tsx`             |
| Switches, checkboxes, choices, text and search fields | `controls.css`, `rows.tsx`              |

`layout.css` loads after `colors.css` and wins where both set the same thing, such as corners.

`threads.css` loads last. It only styles the sidebar of [Threads](https://github.com/dbachelder/pi-roam-threads), after
[T3 Code](https://github.com/pingdotgg/t3code). It finds the parts by their `data-` attributes, so a change in Threads
can undo a rule but never break the sidebar.

## Controls

The controls are those of [Elanor](https://github.com/earendil-works/elanor), Pi's own components, which every plugin
gets from Pi. `controls.css` changes how they look, in every plugin that uses them. `rows.tsx` draws two of the rows that
Pi lends to plugins another way: a choice between a few short options shows them side by side, and text gets a real field.

## Origin

Copied on purpose, to customize it, from `facelift` 0.2.1 and `framelift` 0.18.1 of
[I need to Pi](https://github.com/forktheseguys/i-need-to-pi/tree/4db655aa64333b3905b1df0ac403eceb15b3382c).
Changes there do not arrive here. Their licenses are in `LICENSE`.
