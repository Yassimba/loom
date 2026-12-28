# Verifiers that run on the code

A verifier checks the function that ships, so no hand model stands between the check and the code. The language picks the verifier, and the verifier fixes how much a pass means. Use one of three words for it in the verify skill and in every report:

- **searched**: the tool looked for a breaking input within a time budget and found none. Other inputs can still break the promise.
- **bounded**: no input within the stated bound breaks the promise.
- **proven**: the promise holds for every input.

| Shipped code | Verifier | A pass is |
|---|---|---|
| Python | CrossHair | searched |
| Rust | Kani | bounded |
| Rust that already carries Verus specs | Verus | proven |
| Compiled from Dafny source | Dafny | proven |

Another verifier for the language is fine when it meets the same rules. Read the verifier's current documentation for its syntax and flags before you write a harness.

## What every verifier check needs

- **A harness in the verification files.** It calls the real function and states the promise. A contract or a spec written into product code is a product change, which the user agrees to first.
- **A broken variant that fails.** Break the real function the way the promise guards against, and run the check. A searched or bounded check must fail within its budget or bound. If it passes, raise the budget or the bound until it fails, and keep that value.
- **The counterexample as a call.** Report the input the tool found, what the function returned, and what the promise required, such as "`make_bigger(-10)` returns -10, and the promise is a result above -10".
- **One pinned command** in the verify skill, with the budget or bound in it.

## CrossHair (Python)

- CrossHair calls the function for real, many times. Point it at code that only computes: no writes to a database, a file, or the network. For code with side effects, verify the pure function inside it.
- The arguments need type annotations. CrossHair builds its inputs from them.
- State the time budget for each promise in the command, and report the pass as "searched for N seconds".

## Kani (Rust)

- A harness is a function marked `#[kani::proof]` that takes its inputs from `kani::any()`. Compile harnesses under `#[cfg(kani)]` so that they stay out of the product build.
- Loops and collections need a bound. Keep Kani's unwinding assertions on, so that a bound too small for the code fails the check instead of hiding the inputs past it.
- Report each bound in the code's words, such as "for every list of up to 4 orders".

## Verus (Rust)

- Verus specs live in the product source, so Verus fits a repo that already uses it. In any other Rust repo, use Kani, or ask the user before you add Verus.
- Every `assume` and every function marked `external_body` is trusted, not proven. List each one in the report.

## Dafny

- Dafny proves Dafny source. The proof covers the shipped code only when the build compiles that source into what ships.
- Logic that ships in another language and is rewritten in Dafny is a hand model. Say so, say that the match rests on review, and prefer the verifier for the shipped language.
- Every `assume` and every `{:axiom}` or `{:verify false}` attribute is trusted, not proven. List each one in the report.
