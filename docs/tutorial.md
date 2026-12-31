# Build your first feature

In this tutorial, we will build a small command-line greeter with Loom. We use the first two phases of the Loom flow, **Plan** and **Build**.

```mermaid
flowchart LR
    A[Set up the repo] --> B[Plan: interview]
    B --> C[Plan: spec]
    C --> D[Plan: tickets]
    D --> E[Build: one ticket]
    E --> F[Commit]
    F -->|next ticket| E
```

Before we start, we need:

- A coding agent with Loom. This tutorial uses Claude Code. [Install](index.md#install) has the steps for each agent.
- `git`.

The agent words its replies differently on every run, so yours will not match the examples exactly.

## 1. Make an empty repo

```bash
mkdir greeter
cd greeter
git init
claude
```

The last line starts Claude Code in the new folder. We type the next steps into this session.

## 2. Set up the repo for Loom

We tell Loom where to keep the spec, which says what to build, and the tickets, which split that into small tasks.

```
/setup-loom
```

The agent offers its parts one group at a time. For the **issue tracker**, we pick **local files**, which need no account. We decline the rest.

The repo now has an `AGENTS.md` and `ai-docs/agents/issue-tracker.md`. If that second file is missing, run `/setup-loom` again and pick the issue tracker.

## 3. Plan: let the agent interview us

```
/grill-with-docs I want a command that greets a person by name, in a language they pick.
```

The agent asks one question at a time, and recommends an answer:

```
Which languages does the greeter support at first?

I recommend English, Dutch and Spanish.
```

We answer each question, or say "yes" to accept the recommendation. At the end, the agent asks us to confirm the plan.

The agent may write the terms we agreed on to `GLOSSARY.md`, and big decisions to `docs/adr/`. After a short interview, both may be missing.

## 4. Plan: write the spec

```
/to-spec
```

The agent says how it plans to test the feature. We confirm, or say what to change. Then it writes the spec to `ai-docs/plans/<feature>/PRD.md`, where `<feature>` is a short name it picks.

We open the file and read the user stories. If one is wrong, we tell the agent, and it corrects the spec.

## 5. Plan: split the spec into tickets

```
/to-tickets
```

The agent proposes a numbered list of tickets:

```
1. Greet in English
   Blocked by: none
   Delivers: `greet Ada` prints "Hello, Ada!"
```

We approve the list. The agent writes one file for each ticket to `ai-docs/plans/<feature>/issues/`, numbered from `01`.

## 6. Build: implement the first ticket

```
/implement
```

The agent takes the first ticket that nothing blocks, and works in three stages:

1. **Design.** It draws the change and waits until we approve it.
2. **Code.** Where a test helps, it writes the test first.
3. **Review.** It reviews its own change and reports what it found.

When the ticket is done, we ask the agent for the command that runs the greeter, and try it. If the greeting is wrong, we tell the agent what we saw, and it fixes the code.

## 7. Commit the ticket

```
/commit
```

The agent commits at once. We check the result:

```bash
git log --oneline
```

The log shows one commit, with a message such as:

```
feat(greeter): greet a person by name in English
```

## 8. Build the next ticket

We repeat steps 6 and 7 until `/implement` reports that no ticket is left.

## What we built

We now have a greeter that works, and a commit for each ticket.

The flow has two more phases, **Harden** and **Release**. [How to build a feature with Loom](guides/build-a-feature.md) lists every skill in order.
