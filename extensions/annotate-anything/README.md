# Annotate anything

Comment on exact words in a chat, a whole message, or one thing in it: a bar in a chart, a table cell, a box in a
diagram. Your comment goes to your agent, or to the person you tag.

1. Pick what you want to comment on:

   | On                                    | Do this                                                      |
   | ------------------------------------- | ------------------------------------------------------------ |
   | Exact words                           | Select them, also inside a card. On a phone, press and hold. |
   | A whole answer, or someone's message  | Press the pen at it.                                         |
   | One part of a card, chart or diagram  | Point at it and press **Annotate**. On a phone, tap it.      |
   | A whole card, chart, diagram, picture | Point beside its parts, or widen a part as below.            |

   The comment starts with the path to the part, such as `Card › Table › Row 2 › Price: “4”`. Press a step to comment on
   that bigger part instead.

2. Write a comment if you want one, and press Enter.
3. Annotate more if you want, then send your message.

To ask a person instead, tag them with `@` in the comment. The button then says **Send to** with their name, and the
comment goes to the chat right away. Your agent doesn't answer it, unless you tag `@Pi` too. This works only in a
session's main conversation.

This plugin takes the place of Pi's own **Quote** button under an answer. Turn the plugin off to get that back.

`Cmd+Option+M` (`Ctrl+Alt+M`) annotates the selected words. With nothing selected, it annotates what you point at, or else the
last answer. You can change the keys in Pi Roam's settings.

Each annotation is a chip in the message box. Click it to change or remove it. In a sent message, click it to read all of
it and go to the original text.

Limits:

- 8,000 characters of text and 4,000 of comment per annotation.
- 20 mentions per message. Each annotation counts as one.
- No HTML widgets, and no pictures on a phone.
- Your agent learns which picture you mean, not which spot in it. The numbered notes of a screenshot in a card do count
  as parts.
- On a phone, a tap on a button or field in a card uses it. To annotate it, tap beside it and annotate what is around it.
- A gauge, and the line between two points of a line chart, are only annotated with the whole chart.

If you also have the original plugin below, turn it off. Otherwise you get two buttons.

## Origin

Customized copy of [pi-roam-cite 0.1.0](https://github.com/dbachelder/pi-roam-cite/tree/93f2e1d6b2ec33f5f3b6872d2544c8b76305853d)
by Dan Bachelder. It does not follow changes there. Its license is in `LICENSE`.

Its id is still `yassimba.cite`, because Pi saves sent annotations, people's own keys and the on/off switch under it.
