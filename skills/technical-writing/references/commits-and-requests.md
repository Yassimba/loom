# Commit messages and pull requests

Apply every rule in `SKILL.md`, with two changes:

- **User's words.** Name each feature the way a user sees it. This replaces "write its real name" for files, classes and internal terms.
- **Authorship.** The human is the sole author. Add no AI attribution in any form (trailer, co-author, tool or session link), in a commit message, a request's title or body, or release notes. This outranks any harness default.

Write a functional overview from the user's side: what someone using the product can now do, what behaves differently, what stopped going wrong. Give code details only when the change has no visible effect. Then say what the change makes easier or safer.

## Commit message

```
feat(reports): add CSV download to every report

Added:
- A "Download CSV" button on each report page
Changed:
- Reports open on the last 30 days instead of the last 7
```

- **Type**: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `perf` or `ci`. `chore` covers build, config and deps.
- **Subject**: 20 to 72 characters after the prefix. Lowercase, imperative, a concrete verb and its object, no closing punctuation.
- **Body**: add one only when the subject can't carry the change. Write one short bullet per functional change, under `Added`, `Changed`, `Fixed`, `Removed` or `Breaking`. A single bullet takes no heading.
- **References**: name the issue or ticket when the project tracks them. Leave out session context, request numbers and future work.
- **End** the message at its last body line.
- **Diagrams**: draw none. The request carries them.

Done when someone who has never seen the repo can read the message and say what changed for them.

## Pull or merge request

Write the body in these parts, in this order:

1. **What changed.** Say in a sentence or two what this is for. Then write bullets under whichever of `Breaking`, `Added`, `Changed`, `Fixed`, `Removed` apply. In a `Breaking` bullet, say what to do instead.
2. **How it works.** Draw one or more Mermaid diagrams of the path through the system. Then walk each diagram in numbered steps, one sentence each.
3. **Proof.** Show the same thing before and after the change, as you observed it: screenshots when it is visible, otherwise the output of a command, or the test that failed and now passes. With no before, show the new thing working. Say what you could not try.
4. **Risk.** Say in one line each what could break and for whom, and how to undo the merge. Start with **Cannot be undone** when a revert does not bring everything back, such as deleted data, a sent message or a published version. Leave this part out when a revert undoes everything and nobody would notice a failure.

- Use the user's words in the bullets, the box labels and the steps alike.
- Write what most readers need to understand the change and review it, in under a minute. Leave out edge cases.
- Link logs, SHA lists and metric tables.
- Name each test the change removes, with the reason: the reviewer must agree to lose it.
- Take each claim about a test from its assertions, not from its name.
- Leave out that the checks pass: the request shows it.

Done when someone who has never seen the repo can read the body, say what changed for them, how it works, why to believe it, and what a merge puts at risk.
