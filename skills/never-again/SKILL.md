---
name: never-again
description: Turn a correction into a guardrail that fails the build. Use when the user says they dislike something the agent wrote, gives the same correction a second time, or picks a mechanical finding from a retro.
---

# Never again

A correction the user gives twice is a missing **guardrail**: a check that goes **red** when the mistake comes back. Prose in `AGENTS.md` asks the next agent to remember. A guardrail stops it.

## 1. Name the pattern

The user corrected one line. The guardrail covers the **pattern**: every place the same mistake could be written, by any agent, in any file.

- Fix the line the user pointed at first.
- Write the pattern as one sentence in the user's own words: what the code must contain, or must leave out.
- Find the root cause. Ask what made the wrong code the easy thing to write: a tempting helper, a loose type, a missing wrapper.

Done when the user has confirmed the sentence.

## 2. Climb the ladder

Take the highest **rung** that can hold the pattern. A higher rung catches the mistake earlier and costs the next agent less.

| Rung | The guardrail | Fits when |
| --- | --- | --- |
| 1 | **Make it unwritable**: change the interface or the type so the wrong code has no way to exist | The root cause is a helper or a type that allows the mistake. Ask before you change a public interface. |
| 2 | An option of a linter or type checker the repo already runs | The tool has a rule for it, switched off |
| 3 | A rule of the repo's own, in the rule tool the repo already has. Without one, a Semgrep rule in `.semgrep/` | The pattern is **mechanical**: a fixed shape in the code, a banned call, a naming or file-location rule |
| 4 | A line in the repo's layers tool | The pattern is an import that crosses a boundary |
| 5 | A test | The pattern is about behaviour, and no shape in the code decides it |
| 6 | One line in `CODING_STANDARDS.md`, which the reviewer reads | A **judgement call** that no check can decide |

Done when you can say, for each rung above yours, why it cannot hold the pattern.

## 3. Go red, then green

Build the guardrail test-first. The code that drew the correction is the test.

1. Put the wrong code where the guardrail will see it, and the corrected code beside it. Where the tool has rule tests, this is the rule's test file and it stays in the repo. For Semgrep, mark the two with `ruleid:` and `ok:`, by the [current documentation](https://semgrep.dev/docs/writing-rules/testing-rules).
2. Write the guardrail. See it go **red** on the wrong code and stay green on the corrected code.
3. Write its message for the next agent, who reads nothing else when the build fails. The message says what to write instead and why, in the user's words.

Done when the guardrail is red on the wrong code, green on the corrected code, and its message alone would get you to the fix.

## 4. Sweep the repo

Run the guardrail over the whole repo. Each hit ends one of three ways:

- **Fixed** at the root cause, in this change.
- **A false hit**: the code is right. Narrow the guardrail until it passes, and add the code to the test as a green case. A guardrail that cries wolf gets switched off.
- **Too many to fix here**: show the user the count and three examples, and ask.

Done when the repo's verify command is green with the guardrail on, and no hit was silenced with an inline ignore.

## 5. Prove it bites

Put the wrong code back in a scratch change and run the repo's verify command, the one its hooks and its pipeline run. A repo with no verify command goes to `/setup-loom` first.

Done when you have seen verify go red with your message, and dropped the scratch change.

## Report

Give the user the pattern sentence, the rung and why, the guardrail's file, and the hits fixed.
