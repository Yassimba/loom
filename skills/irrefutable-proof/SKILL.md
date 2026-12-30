---
name: irrefutable-proof
description: Prove that a change works by using the live app as a real user would. Use for "prove it works", "e2e" or "smoke test".
---

# Irrefutable Proof

Give **irrefutable proof** that the change works: a tester who never saw the code watched every journey work in the live app, and it survived every attempt to break it. The tester also holds the app to two principles that keep cognitive load low: least astonishment (it behaves as its user expects) and progressive disclosure (it reveals complexity gradually). You know the code, so the tester is a subagent.

## 1. Update the journeys

`ai-docs/journeys.md` lists what the project's users do. It starts with how to start the app, then has one journey per feature: where, what the user does, what they should see, what should be stored. For example: "**Export orders.** CLI: run `export --csv` with three orders. The file has three rows, one per order."

Add or rewrite the journeys the change affects, in a user's words with no function or file names.

Done when every changed behaviour has a journey, and you have picked this run's journeys: the changed ones and those that share their feature or data.

## 2. Hand them to a tester

Start one subagent. Its whole prompt is the full paths of `ai-docs/journeys.md` and [`tester.md`](tester.md), and the names of this run's journeys. On a host without subagents, follow `tester.md` yourself with the code closed.

Done when every journey has a verdict.

## 3. Settle what was refuted

Either the journey is outdated, and you rewrite it, or the app is wrong. Then write one regression test with `/tdd`, fix the bug with `/diagnosing-bugs`, and prove the test: take the fix out and see it fail, put it back and see it pass. Hand the journey to a new tester.

Done when no journey is refuted.

## 4. Verdict

Open the evidence behind each verdict before you repeat it; a tester's word alone is not proof. End with one row per journey (verdict, evidence folder), the bugs you fixed, and the surprises, worst first: each place the app adds cognitive load, with what a user would expect instead. Surprises are for the user to decide on; the code stays as it is.
