# Loom theme

Gives Pi Roam a calm look, in light and dark. To go back to Pi's own look, turn it off under **Plugins**.

If you have **Facelift** or **Framelift** from I need to Pi, turn those off first. This plugin replaces both.

## Change the look

| To change                                             | Edit                                                                   |
| ----------------------------------------------------- | ---------------------------------------------------------------------- |
| Colors, fonts and text sizes                          | `colors.css`                                                           |
| Frame, tabs, corners, spacing and link color          | `layout.css`                                                           |
| The look on a phone, and the color of the phone's bar | `phone.css`, `bar-color.tsx`                                           |
| Icons                                                 | `icons.ts`                                                             |
| Buttons in the title bar                              | `bar.tsx`                                                              |
| The way back to the last chat                         | `back.ts`                                                              |
| The Apps list beside a chat                           | `launcher.tsx`, `apps.module.css`                                      |
| Dragging, archiving and unread marks in the sidebar   | `drag.tsx`, `archive.tsx`, `unread.tsx`                                |
| The sidebar of [Threads]                              | `threads.css`, `threads.tsx`                                           |
| The groups in the Inbox of [Threads]                  | `inbox-groups.tsx`                                                     |
| Beads, pull requests and orbs on the sidebar's rows   | `thread-marks.tsx`, `bead-door.tsx`, `chat-facts.tsx`, `chat-pulls.ts` |
| The menu with other plugins' pages                    | `pages-menu.tsx`                                                       |
| The sidebar's filter                                  | `rail-filter.tsx`                                                      |
| Swiping a chat to archive it                          | `swipe.ts`, `row-swipe.tsx`                                            |
| Swiping the phone's sidebar open from the edge        | `edge-swipe.ts`                                                        |
| The sidebar's button under the message box on a phone | `phone-foot.tsx`                                                       |
| Repairing the page when its sidebar no longer opens   | `sidebar-repair.ts`                                                    |
| The strip beside a chat                               | `chat-map.tsx`, `use-marks.ts`, `spread.ts`, `marks.ts`, `worker.ts`   |
| The model picker under the message box                | `model-picker.tsx`, `model-sheet.tsx`, `models.ts`                     |
| Switches, checkboxes, choices, text and search fields | `controls.css`, `rows.tsx`                                             |
| The orb that turns while an agent works               | `orb.ts`, `orb.css`                                                    |
| The orb's color, which is that of the project         | `project-color.ts`, `orb-project.tsx`                                  |

`layout.css` loads after `colors.css`, so it wins where both set the same thing.

## Origin

A customized copy of `facelift` 0.2.1 and `framelift` 0.18.1 from [I need to Pi]. Changes there do not arrive here. Their
licenses are in `LICENSE`. The orb is `solving` from [thinking-orbs], as in InNeR while it solves a load flow, in the
color that [Threads] gives the project. The Threads sidebar follows the look of [T3 Code].

[use-gesture] follows swipes and the drag that merges two areas, [fuzzysort] searches the models, and most icons are [Lucide]'s.

[use-gesture]: https://use-gesture.netlify.app
[fuzzysort]: https://github.com/farzher/fuzzysort
[Lucide]: https://lucide.dev
[thinking-orbs]: https://libraries.dev/orbs
[Threads]: https://github.com/dbachelder/pi-roam-threads
[I need to Pi]: https://github.com/forktheseguys/i-need-to-pi/tree/4db655aa64333b3905b1df0ac403eceb15b3382c
[T3 Code]: https://github.com/pingdotgg/t3code
