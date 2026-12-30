---
name: blueprint
description: Sketch a code change, new system or module boundary in Mermaid before building it.
---

# Blueprint

Design the proposed change, load the `ponytail` skill if available and reuse as much of the existing code and interfaces before adding abstractions or dependencies.

We are looking for the pareto optimal solution

Redesign from first principles: read every affected file, then ask "if we were writing this from scratch with this requirement, what would we build?" Design that, as if the requirement had been a foundational assumption, instead of bolting the change onto the existing design.
Propagate it through every reference: types, docs, examples, rationale sections. Think through the whole redesign, then deliver it incrementally.

Subtract before you add: remove complexity first, then build, and leave the design simpler and more capable behind the same or smaller surface.
Cut to the minimum before investing in quality. Design for observed usage and the validators, parsers, and guards the spec demands; speculative ones stay out.
Delete what the change makes redundant (code, instructions, references with no novel content) instead of leaving a stub.

Start from the data shape: define the core types, trace every access pattern, and choose structures that match the dominant paths. DRY the structure, not every line.

Encode the domain in that structure instead of scattering it across conditionals; the right one makes invalid states unrepresentable and deletes branches:

- a state machine for scattered booleans or phase checks
- a typed model for loose parameters
- a map, registry, or discriminated union for branching spread across files
- a reducer for ad hoc mutations
- an index, queue, or normalized collection where the access pattern calls for it

The sign it was skipped: a feature that grows an if/else chain by one more branch, or a second boolean that must stay in sync with the first.
Keep boring code when the shape is clear, local, and unlikely to grow; an abstraction earns its place by removing branches or invalid states.

Where actors share state, ask what happens when another actor modifies it concurrently; isolate unless the answer is "nothing".

When the change designs a new system or draws module boundaries, follow [`references/modularity-design.md`](references/modularity-design.md) first: it balances the coupling between the modules, and the blueprint then presents that design.

Then present the change using mermaid diagrams, clear enough to decide whether and how to build it:
the goal, current versus proposed behavior, affected code, key trade-offs, build order,
and how success will be verified. Ground existing behavior in source; distinguish
proposals and unknowns from facts.

Use fenced `mermaid` blocks; they render automatically in the user's session.
At minimum, show the structure, input and output flow, interface dependencies, and a code snippet of the core types and main interfaces.

Give the build order as small single-purpose commits: removals first, then the scaffold (whatever helps every later phase: CI, tests, shared types), then the logic.

Add object lineage or lifecycle views when they make the proposal easier to assess.
Use the diagram types that fit. Use complementary views for distinct questions.

Mark upcoming changes with `:::red` for removed, `:::green` for added, and `:::orange` for changed.
