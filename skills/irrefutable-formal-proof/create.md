# Create a verify skill

Verify one property of the code where it matters most, and leave a verify skill for the next agent, who reads it cold, mid-change, and has never seen your work.

## Choose the target and the tool

A good target is a promise the code makes, where a break harms users and tests rarely reach the case that breaks it. Choose the strongest such target in the repo, not the one that is easiest to verify. If the user named an area or a bug, start there.

The question chooses the tool:

- **Can events happen in a bad order?** A model checker over a small model of the design. TLA+ is the default, in any language.
- **Can stored data take a bad shape?** The same model checker, over a model of the records and the writes that change them. [`references/tla.md`](references/tla.md) shows how to model a data shape.
- **Does the code behave for every input?** A verifier that runs on the code itself. Choose it with [`references/verifiers.md`](references/verifiers.md). If no verifier runs on this language, say so, and test the real code with generated inputs rather than a hand model of the function.
- **Must it hold at every size, where a bound is not enough?** A proof.

Prefer a tool that the repo's developers can install and run, and tell the user why you chose it.

For a TLA+ model, three references apply:

- Write it with [`references/tla.md`](references/tla.md).
- Run it with `everystate`, pinned, as [`references/everystate.md`](references/everystate.md) shows. It needs no Java, so the next agent can run the check with one command.
- Read every result with [`chart.md`](chart.md), which shows each broken invariant as its shortest path in plain words.

## Conform the code to the model

A TLA+ pass covers the model. When the modeled steps run in code you can exercise, record a run and check it against the spec with trace conformance, in [`references/everystate.md`](references/everystate.md). Record a run that takes the failure paths the model includes. A run that the spec rejects means the model or the code is wrong, and you settle which against the code before you go on.

When no run can be recorded, say so in the report, and say that the match between model and code rests on review.

## Generate the verify skill

Write a project-local skill with frontmatter that names the area and says when to use it. Without frontmatter, the skill never registers. From the skill alone, the next agent must be able to:

- tell whether a change touches the verified code;
- run the check;
- tell a real bug from a modeling error;
- update the verification when a change is intended;
- move the sync commit forward, only after it confirms that the verification describes the code at the new commit.

If the check is a TLA+ model, the verify skill holds the pinned `everystate` commands: the model check, the broken config that must fail, and the conformance check with the test that records its trace. Tell the next agent to read every result with `/irrefutable-formal-proof`. Refer to it by name only. Its chart commands, options, and file paths change between releases and machines, so copy none of them into the verify skill or its scripts.

## Prove it before you hand off

A verify skill that was never run is a draft. Follow it once, as the next agent would, on a scratch change that breaks the property in the real code. It must catch the break. If it misses the break, fix the skill or the verification, not the scratch change. Then drop the scratch change and confirm that the check is back where it started: passing, or failing only on the findings you will report.

Tell the user that `/irrefutable-formal-proof` also brings the verification back in line after changes that skip the check.
