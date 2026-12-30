# How to build a feature with Loom

Take an idea to a pull request that is ready to merge. If this is your first try,
follow the [tutorial](../tutorial.md) instead.

You need the full `loom` install, because the [roles](../roles.md) hold only part
of these skills. Run [`/setup-loom`](set-up-a-repo.md) once in the repo, so that
Loom knows where to keep the spec and the tickets.

## The four phases

![The Loom engineering flow: Plan, Build, Harden and Release, each with its skills in order. Build repeats for every ticket.](../assets/engineering-flow.png)

Repeat **Build** for every ticket. When `/implement` finds no ticket left, go on
to **Harden**.

| Phase       | Skill                       | What it does                                                         |
| ----------- | --------------------------- | -------------------------------------------------------------------- |
| **Plan**    | `/grill-with-docs`          | Asks you questions until the plan is clear, and writes down the terms and decisions |
|             | `/bdd`                      | Optional. Asks you for examples of the behaviour and writes them down |
|             | `/to-spec`                  | Writes the spec to your issue tracker                                |
|             | `/to-tickets`               | Splits the spec into tickets                                         |
| **Build**   | `/implement`                | Builds the next ticket: a design for you to approve, tests first, then a code review |
|             | `/no-comments`              | Deletes the comments that the code does not need                     |
|             | `/cleanup`                  | Removes needless complexity, and makes names and docstrings clear |
|             | `/irrefutable-proof`        | A tester that never saw the code uses the app as a user would        |
|             | `/commit`                   | Commits the ticket                                                   |
| **Harden**  | `/refactor`                 | Redesigns the code to be simpler to maintain and cheaper to run      |
|             | `/refactor-tests`           | Improves the tests. Breaks the code on purpose to find bugs that they miss |
|             | `/stitch`                   | Only for a library. Calls its API at random to find crashes |
|             | `/security-audit`           | Reviews the code for vulnerabilities                                 |
|             | `/code-review`              | Reviews the whole branch against the spec                            |
|             | `/irrefutable-proof`        | Checks that the app still works after the refactor                   |
|             | `/irrefutable-formal-proof` | Most features skip it. Checks the riskiest code with a proof tool |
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

| You start from                    | Skill                            | What it does                                             |
| --------------------------------- | -------------------------------- | ------------------------------------------------ |
| A bug                             | `/diagnosing-bugs`               | Finds and fixes the bug. Go on from `/cleanup`   |
| A codebase that is hard to change | `/improve-codebase-architecture` | Suggests fixes and asks you questions about the one you pick. Go on from `/to-spec` |
| Work too big for one session      | `/wayfinder`                     | Lists the decisions to make, and settles them one by one. Go on from **Plan** |

To go on in a new session, type `/handoff`. It writes a document for the next
session to read.

## When the agent gets it wrong

`/never-again` turns your correction into a check that fails the build when the
agent makes the same mistake again.
