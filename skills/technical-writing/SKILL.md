---
name: technical-writing
description: Technical writing standard. Use when writing or reviewing docs, READMEs, docstrings, code comments, RFCs, PR descriptions or commit messages.
---

# Technical writing

Write so a tired engineer understands on the first read. Write the prose with /write-simply. Then check every sentence against every rule here. Finish with /unslop. When a rule makes a sentence worse, rewrite the sentence or leave it.

## Read first

Read the file for the document you are writing:

- **Tutorial, how-to guide, reference page, explanation**: [references/diataxis.md](references/diataxis.md).
- **README**: [references/readme.md](references/readme.md).
- **Docstring, code comment**: [references/docstrings.md](references/docstrings.md).
- **Commit message, pull or merge request**: [references/commits-and-requests.md](references/commits-and-requests.md).

## Draw first

Before you write a section, find each **shape** in it: a flow, a sequence between parties, a set of states, a hierarchy, a decision, a before and after, a timeline. Draw each shape as a diagram.

- Replace the prose with the diagram. Keep only the why beside it.
- Draw one idea per diagram. Use short labels. Split a diagram past ten nodes.
- Draw Mermaid where it renders. Everywhere else, draw **ASCII art**: boxes of `+`, `-` and `|`, joined by `-->`, `v` and `^`.

Done when every shape is a diagram. If the document has no diagram, search it for shapes once more.

## Plain language

Use plain language that’s easy to understand. The goal is to make your documentation as accessible as possible. A good guideline is to ask yourself if there are any acronyms or technical terms in your documentation that some folks in your target audience won’t understand. If that’s the case, either swap them for simpler language, or make sure they’re defined in your document.

Keep it concise
Document only necessary information. Trying to cover every possible edge case will overwhelm your readers. Instead, write docs that help the vast majority of readers get started, understand core concepts, and use your project.

Additionally, keep each document focused on a particular topic or task. If you find yourself including information that isn’t strictly necessary, move it into separate, smaller documents and link to them when it’s helpful.

## Sentences

- Put the condition before the instruction, and the warning before the step it guards.
- Write one instruction per sentence. Split an instruction past 20 words, and any other sentence past 25.
- Cut "simply", "easy", "quickly" and "please" from a procedure.
- Make each heading state the point.
- Bold UI elements.
- Introduce a list with a complete sentence.

## One reading only

- Keep "only" and "not" next to the word they change.
- Point every "it", "they" and "this" at one named thing. Replace a "this" or "which" that stands for a whole clause with the noun.
- Break up a string of three or more nouns.
- Say which parts an "and" or "or" joins.
- Use a period in place of a semicolon, "and" or "or" in place of a slash, and the plural in place of "(s)".

## True to the repo

- Run or trace every command, path, flag, name, version, link and example to the file that defines it. Write its real name. Remove what you can't trace, or ask.
- Show the output an example gave.
- Give the command that regenerates a count or a tree.
- Indent code snippets with tabs.
