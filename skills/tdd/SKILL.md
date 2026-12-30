---
name: tdd
description: Test-driven development. Use when the user wants to build features or fix bugs test-first, mentions "red-green-refactor", or wants integration or property-based tests.
---

# Test-Driven Development

TDD is the red → green loop. Every section here applies on every cycle: consult them before and during the loop.

When exploring the codebase, read `GLOSSARY.md` (if it exists) so test names and interface vocabulary match the project's domain language, and respect ADRs in the area you're touching.

## What a good test is

Tests verify behavior through public interfaces, not implementation details. Code can change entirely; tests shouldn't. A good test reads like a specification — "user can checkout with valid cart" tells you exactly what capability exists — and survives refactors because it doesn't care about internal structure. Each test makes one logical assertion.

Read [mocking.md](mocking.md) before you write a mock or a fake.

## Test value gate

Before writing a test, name the meaningful bug it would catch. If you cannot, do not write the test.

Skip assignments, logic-free getters/setters, constants and types, pass-through wiring, framework behavior, and behavior already covered through a higher stable seam. Test business rules, meaningful branches and transformations, failures, invariants and state transitions, integration boundaries, user-visible workflows, and regressions.

## Test pyramid — which layer

The tests form a **test pyramid**: many fast unit tests at the base, fewer integration tests above them, the fewest end-to-end tests at the top. Write each test at the **lowest layer** that can prove the behaviour, and go up a layer only for what the layer below cannot prove.

| Layer       | Proves                                                              | Seam                                                            |
| ----------- | ------------------------------------------------------------------- | --------------------------------------------------------------- |
| Unit        | A decision: a branch, a calculation, a parse, a state transition    | A pure function, or a service with fakes at the system boundary |
| Integration | Wiring: real SQL, the HTTP contract, each status code once          | A repository, a route handler                                   |
| End-to-end  | One journey per critical flow, and what needs the whole running app | The app as its user meets it                                    |

When a decision is only reachable from a higher layer, extract it into a pure function named from the domain and test it there.

**Pyramid check.** The work is done when the tests it added, counted by layer, form a pyramid: unit outnumbers integration, and integration outnumbers end-to-end. Push an inverted layer's tests down until it holds, and report each test that stays high with what only its layer proves.

**Property tests.** Every seam below end-to-end also gets property tests, written with the language's property-testing library (in Python: Hypothesis, Hypothesis stateful and Schemathesis). Read [property-tests.md](property-tests.md) before you write the first test.

## Seams — where tests go

A **seam** is the public boundary you test at: the interface where you observe behavior without reaching inside.

**Test only at pre-agreed seams.** Before writing any test, write down the seams under test, each with its pyramid layer, and confirm them with the user. You can't test everything — agreeing the seams up front is how testing effort lands on the critical paths and complex logic instead of every edge case.

Ask: "What's the public interface, and which seams should we test?"

When the shape of that interface is itself in question — how deep the module is, where the seam belongs, what the interface should expose — use the `/codebase-design` skill for the vocabulary. It is the shared source of the module, interface, depth, seam, adapter, leverage and locality terms, and it is a reference to consult, not a session to run.

## Anti-patterns

[tests.md](tests.md) shows the first two as code, each beside its fix. Read it when you cannot tell whether a test you wrote is one of them.

- **Implementation-coupled** — mocks internal collaborators, tests private methods, asserts on call counts or call order, is named for how the code works, or verifies through a side channel (querying the database instead of using the interface). The tell: the test breaks when you refactor but behavior hasn't changed.
- **Tautological** — the assertion recomputes the expected value the way the code does (`expect(add(a, b)).toBe(a + b)`, a snapshot derived by hand the same way, a constant asserted equal to itself), so it passes by construction and can never disagree with the code. Expected values must come from an independent source of truth — a known-good literal, a worked example, the spec.
- **Mock drift** — a boundary mock returns, raises or writes something the real dependency never would, so the test passes against behavior that doesn't exist. Take the mock's behavior from an independent source of truth too: a recorded response, the dependency's docs or types, a contract test.
- **Horizontal slicing** — writing all tests first, then all implementation. Bulk tests verify _imagined_ behavior: you test the _shape_ of things rather than user-facing behavior, the tests go insensitive to real changes, and you commit to test structure before understanding the implementation. Work in **vertical slices** instead — one test → one implementation → repeat, each test a **tracer bullet** that responds to what the last cycle taught you.

## Rules of the loop

- **Red before green.** Write the test first and run it. It is **red** when it fails on the missing behaviour; a failure on an import, a typo or the test's own setup is not red yet.
- **Green is minimal.** Write only the code that turns this test green, with the rest of the suite still green.
- **One slice at a time.** One seam, one test, one minimal implementation per cycle.
- **Refactoring is not part of the loop.** It belongs to the review stage (see the `code-review` skill), not the red → green implementation cycle.
