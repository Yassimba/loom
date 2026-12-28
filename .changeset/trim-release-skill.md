---
"@yassimba/loom": minor
---

`/release` now stays with the pull or merge request after it opens it: it fixes failing checks, resolves conflicts, and shows you the review comments so you pick which ones it acts on, until the request is ready to merge. The description is a plain overview of what was added, changed, fixed, removed or broken, followed by a diagram and short steps that show how it works, with no ticket references. It no longer runs lint, type-check and tests itself, or asks before it commits: pre-commit hooks and CI do the checking.
