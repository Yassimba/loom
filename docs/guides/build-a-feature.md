# How to build a feature with Loom

The Loom skills form one flow, from an idea to a merged pull request. Run them
in the order below. For a first try, follow the [tutorial](../tutorial.md): it
uses only the first two phases.

Before your first feature, run `/setup-loom` once in the repo. It sets up the
issue tracker that holds the spec and the tickets. [How to set up a repo for
Loom](set-up-a-repo.md) describes each part.

The flow needs the full `loom` install. The [roles](../roles.md) hold only
part of it.

## The four phases

![The Loom engineering flow: Plan, Build, Harden and Release, each with its skills in order. Build repeats for every ticket.](../assets/engineering-flow.png)

**Build** is a loop. After `/commit`, `/implement` takes the next ticket.
When no ticket is left, go on to **Harden**.

| Phase       | Skill                       | What it does                                                         |
| ----------- | --------------------------- | -------------------------------------------------------------------- |
| **Plan**    | `/grill-with-docs`          | Interviews you until the plan is sharp, and writes down the terms and decisions |
|             | `/bdd`                      | Asks you for concrete examples of the behaviour and writes them down. Optional |
|             | `/to-spec`                  | Writes the spec to your issue tracker                                |
|             | `/to-tickets`               | Splits the spec into tickets                                         |
| **Build**   | `/implement`                | Builds the next ticket: a design for you to approve, tests first, then a code review |
|             | `/no-comments`              | Deletes the comments that the code does not need                     |
|             | `/cleanup`                  | Removes unneeded complexity and unclear names, and rewrites unclear docstrings |
|             | `/irrefutable-proof`        | A tester that never saw the code uses the live app as a user would   |
|             | `/commit`                   | Commits the ticket                                                   |
| **Harden**  | `/refactor`                 | Redesigns the code so it is simpler to maintain and cheaper to run   |
|             | `/refactor-tests`           | Brings the tests up to standard, and uses mutation testing to harden them |
|             | `/stitch`                   | Throws random calls at a library's API to find crashes. Skip it for an app |
|             | `/security-audit`           | Reviews the code for vulnerabilities                                 |
|             | `/code-review`              | Reviews the whole branch against the spec                            |
|             | `/irrefutable-proof`        | Proves the app still works after the refactor                        |
|             | `/irrefutable-formal-proof` | Formally verifies the code where a bug costs the most. Most features skip it |
| **Release** | `/technical-writing`        | Updates the README and the docs to match the change                  |
|             | `/architecture-documentation` | Updates the architecture documentation                             |
|             | `/release`                  | Opens the pull request and watches it until it is ready to merge     |
|             | `/retro`                    | Suggests changes to the agent's setup, so the next run goes better   |

## When the feature has a screen

`/impeccable` designs and builds frontends. Add it to the phases like this:

| Phase       | Command                | What it does                                              |
| ----------- | ---------------------- | --------------------------------------------------------- |
| **Plan**    | `/impeccable shape`    | Plans the screens before any code                         |
| **Build**   | `/impeccable`          | Builds the screen. `/implement` calls it for you          |
| **Harden**  | `/impeccable critique` | Reviews the design as a user would meet it                |
|             | `/impeccable audit`    | Checks accessibility, speed and screen sizes              |
|             | `/impeccable polish`   | Does the final pass before you ship                       |

## Other ways in

Some work does not start with an idea. These skills lead into the same flow:

| You start from                    | Skill                            | Then                                             |
| --------------------------------- | -------------------------------- | ------------------------------------------------ |
| A bug                             | `/diagnosing-bugs`               | Finds and fixes the bug. Go on from `/cleanup`   |
| A codebase that is hard to change | `/improve-codebase-architecture` | Scans it and grills you on the fix you pick. Go on from `/to-spec` |
| Work too big for one session      | `/wayfinder`                     | Maps the decisions to make. Go on from **Plan**  |

When a session runs out in the middle of the flow, `/handoff` writes a
document that the next session picks up.

## When the agent gets it wrong

When the agent writes something you don't like, `/never-again` turns your
correction into a check that fails the build from then on.
