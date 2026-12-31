# How to set up a repo for Loom

`/setup-loom` tells the planning skills where to keep their tickets. It also adds checks that stop broken or unsafe code.

You need a git repo and an agent with [Loom installed](../index.md#install).

## Run the setup

1. Start your agent in the root of the repo.
2. Type `/setup-loom`.
3. The agent explains the parts that are missing, one group at a time. Pick the ones you want, and it sets them up.
4. If a part needs a secret, such as an API key, the agent writes a script that asks you for it. Run that script yourself.

To add a part later, run `/setup-loom` again.

## Choose an issue tracker

`/to-spec`, `/to-tickets` and `/wayfinder` write to the tracker you pick.

| Tracker     | Pick it when                                                    | You need                  |
| ----------- | --------------------------------------------------------------- | ------------------------- |
| Local files | You work alone, or you want no account. Files go in `ai-docs/plans/` | Nothing |
| GitHub      | The repo is on GitHub                                           | The `gh` command          |
| GitLab      | The repo is on GitLab                                           | The `glab` command        |
| Beads       | Several agents work at once and must not take the same ticket  | The `br` and `bv` commands |

## The parts it can set up

The agent offers only the parts that fit your repo.

**For the agent**

| Part           | What you get                                                                      |
| -------------- | --------------------------------------------------------------------------------- |
| RTK            | Shorter command output, which costs fewer tokens                                  |
| Issue tracker  | The skills know how to use your tracker                                           |
| Domain docs    | The skills read your glossary and your recorded decisions                         |
| Agent docs     | The agent's notes go in `ai-docs/`, which git ignores                             |
| Secrets        | Your secrets move out of `.env` to a safer store. `secretspec.toml` lists their names |
| Permissions    | The agent cannot read secrets, force a push, or skip a hook                       |
| Guardrail rule | The agent may weaken a check only with the reason written beside it               |
| SonarQube      | The agent can read SonarQube findings                                             |
| Archi          | The agent can read and change the ArchiMate model that is open in Archi           |

**Checks before each commit and push**

| Part              | What it stops                                                 |
| ----------------- | ------------------------------------------------------------- |
| Leaks             | A secret in a commit                                          |
| Commit check      | A commit message that does not follow [Conventional Commits](https://www.conventionalcommits.org) |
| Security scan     | Code with a known unsafe pattern                              |
| Own rules         | A mistake you corrected before, with `/never-again`           |
| Tests             | A push with failing tests, or with less test coverage than you set |
| Pipeline scan     | An unsafe GitHub Actions workflow                             |
| Verify            | Nothing itself. It is one command that runs every check       |
| Branch protection | A change to the main branch that skipped the checks           |

**For Python and for TypeScript**

| Part                 | What it does                                                |
| -------------------- | ----------------------------------------------------------- |
| Linter and formatter | Finds style errors and formats the code                     |
| Type checker         | Finds type errors                                           |
| Complexity limit     | Stops a function that is too complex                        |
| Unused code          | Finds code that nothing uses                                |
| Layers               | Checks that each layer of your code imports only what it may |
| Speed                | Python only. Stops a push that makes the code slower        |
| Lockfile             | Checks that the lockfile matches the dependencies           |
| Dependency audit     | Finds dependencies with a known vulnerability               |
| Release wait         | Waits two days before it uses a new release of a dependency |

The [`setup-loom` skill](https://github.com/Yassimba/loom/blob/main/skills/setup-loom/SKILL.md) names the tool behind each part.
