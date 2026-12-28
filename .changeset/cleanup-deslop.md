---
"@yassimba/loom": minor
---

`cleanup` now runs the `deslop-please` linter when it is installed, and treats module cycles, tangles, leaked fields and shallow modules as findings. If the linter is missing, it offers once to install it.
