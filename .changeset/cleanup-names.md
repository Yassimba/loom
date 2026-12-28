---
"@yassimba/loom": minor
---

`/cleanup` now also cleans up names and comments. It gives each concept one name everywhere, renames what does not explain itself, drops filler words, and keeps only the comments that say why. Names that outside code or stored data depend on are reported and left alone. It also finds one concept implemented more than once, even when the copies are written differently, and merges them only when they behave the same in every edge case.
