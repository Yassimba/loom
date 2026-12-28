# Docstrings and comments

The reader has the source file and nothing else. Apply every rule in `SKILL.md`.

Change docstrings and comments only. When the real fix is code, propose it.

**NumPy style is the standard.** Convert a Python docstring in Google or reST style to it. Keep the format a language's tools read: TSDoc, rustdoc. In any other language, write NumPy's sections (Parameters, Returns, Raises, Examples) in its comment syntax.

## Steps

1. Read each body. Then write its docstring by **Rules** and its language's section.
2. Run the doc linter the language's section names. Done when it reports nothing.

## Rules

- **Now only.** Say what the code does and how. Leave out history, plans, "could", and ticket or ADR names.
- **Short.** Write one summary line. Add at most one short paragraph and one sketch.
- **Sketch.** Draw each shape (**Draw first**) as ASCII art, in at most 15 lines:

  ```
  +-------------------+
  | value below zero? | -- no --> None
  +-------------------+
            |
           yes
            v
  +-------------------+
  | time unit?        | -- no --> None
  +-------------------+
  ```

- **Every symbol.** Give an internal symbol one sentence and no sections. Give a public symbol the sections of its format, and say in each what the signature does not.
- **Field, attribute, property.** Document it only when its name and type leave its meaning open.
- **Override.** Point at the base when the override keeps the base contract.
- **Test.** Say in one line what correct looks like.
- **Module, file.** Name its role in the system in one sentence. Leave its symbols to their own docstrings.
- **Examples.** Make them run, as doctests where the language has them.
- **Constants.** Name the constant. Leave its value in the code.
- **The code wins.** When the docstring and the body disagree, rewrite the docstring.
- **`@cc` contract lines.** Keep them word for word.
- **Comments.** Say why. Delete restatements, commented-out code, banners and doubts.

## Python

- **Public**: in `__all__`, or named without a leading underscore.
- **Summary**: imperative. "Return X".
- **Parameters**: list every parameter except `self` and `cls`. Add `optional` when it has a default.
- **Returns**: leave it out when the function returns `None`.
- **Class with an `__init__`**: put Parameters on the class docstring.
- **Dunder, nested function**: say in one line what it does.
- **`@overload`**: put the docstring on the implementation.
- **Override**: `"""See base class."""`.
- **Linter**: `ruff check --select D`, with `convention = "numpy"` under `[tool.ruff.lint.pydocstyle]`. Doctests: `pytest --doctest-modules`.

## TypeScript and JavaScript

- **Public**: exported and reachable from the package entry point. Where everything is exported for tests: imported outside its own directory.
- **Summary**: third person. "Splits a dotted ID…".
- **`@param`**: put a hyphen after the name. Leave the types to the signature in TypeScript. Put them in braces in untyped JavaScript.
- **`@returns`**: leave it out for `void` and `Promise<void>`.
- **`@deprecated`**: name the replacement with `{@link}`.
- **Overloads**: document each overload signature. Editors show the doc of the one that matched.
- **Override**: `/** {@inheritDoc Base.method} */`.
- **Inline callback**: when it needs explaining, make it a named function.
- **Test**: write the docstring as the `it("…")` title.
- **Package entry point**: add a `@packageDocumentation` block.
- **`@example`**: it never runs. Run it yourself, or mirror it in a test.
- **Linter**: `eslint-plugin-tsdoc` for tag syntax, `eslint-plugin-jsdoc` (`jsdoc/require-jsdoc`, `publicOnly` off) for presence.

## Rust

- **Public**: `pub` and reachable from the crate root.
- **Summary**: third person. Make the first line stand alone: item indexes show only that line.
- **Parameters**: rustdoc has no section for them. Say in the prose what each one means.
- **`# Errors`**: on every `pub fn` that returns `Result`. Name each variant and when it fires.
- **`# Panics`**: on every deliberate panic.
- **`# Safety`**: on every `unsafe fn`.
- **`# Examples`**: hide setup lines with a leading `# `.
- **Deprecation**: use the `#[deprecated(since, note)]` attribute.
- **Enum**: give every variant a line.
- **Trait**: say what implementers promise, and in each method what an implementation must do. Document a trait impl only when it behaves in a surprising way.
- **Linter**: `#![warn(missing_docs)]`, and clippy's `missing_errors_doc`, `missing_panics_doc` and `missing_safety_doc`. Doctests: `cargo test --doc`.
