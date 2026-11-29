# Performance review

Which code spends more compute, memory or I/O than its work requires?

Read the [review contract](../references/review-contract.md). A **heavy path** is code whose cost grows with its input: a loop over data, nested iteration, recursion, a sort or search, a query, or I/O inside a loop. A library swap that happens to be faster belongs to the oss topic.

## 1. Inventory

Find every heavy path in scope. For each, give the big-O complexity for every resource class it uses, in terms of named inputs such as `n = orders`:

- **Compute:** time on the CPU.
- **Memory:** peak allocation, and what is held for how long.
- **I/O:** round trips to disk, network and database, and the bytes moved.

Cite the `file:line` of the operation that dominates each one.

## 2. Rank

Rank the heavy paths by their cost at the input sizes the system really sees. Take the sizes from tests, fixtures, configuration and documentation, and mark any size you assumed.

Take the **top five** through steps 3 to 5. List the rest in the coverage table as "later", with their complexity.

## 3. Characterize

For each of the five, state:

- the type of work: a join, search, deduplication, aggregation, traversal, parse or similar
- the inputs, with their sizes and how they are distributed
- the outputs
- the constraints: latency, memory limits, ordering, freshness, the runtimes supported
- the invariants any replacement must keep

## 4. Research

For each of the five, search online for the state-of-the-art approach to that type of work under those constraints. Where you can send subagents, send one per path, in parallel.

Use sources published or updated recently: papers, benchmarks, and the documentation or source of libraries at a version the project can install. Cite each one with its URL and date. What you remember from training is a lead to verify, never a source.

## 5. Propose

For each of the five, list the candidate approaches, the current code included. Give each its complexity per resource class and the cognitive load it adds or removes.

Drop every dominated candidate. Propose the **Pareto optimal** ones: no other candidate is better on compute, memory, I/O or cognitive load without being worse on another. Where several remain, name the trade each one makes and recommend one for the stated constraints. Current code that is Pareto optimal is kept with that as its reason.

The **Check** of a performance finding is a benchmark at a realistic input size, beside the test that guards its behaviour line. Use the project's benchmark tool. Without one, take pytest-benchmark for Python code and hyperfine for a command. Measure before and after on the same machine, and give both numbers.

## Completion

Every heavy path in scope has its complexity for every resource class. Each of the top five has its characterization, its cited sources and its Pareto optimal candidates. The rest are listed as later.
