# loom

## 3.0.0

### Major Changes

- e0d8798: `ponytail`, `i-have-adhd`, `commit` and `write-simply` are now on from the start of every session in Claude Code and Pi, and subagents get all but `i-have-adhd`. A hook in Loom loads them, so the `ponytail` plugin and the two Pi packages are gone. If you installed `ponytail@loom`, run `claude plugin uninstall ponytail@loom`.

### Minor Changes

- d9974d1: New skill `architecture-documentation`: write or update architecture documentation with the arc42 template. For each of the twelve arc42 sections it carries the full arc42 guidance, all practical tips, and the same section from twelve real systems, diagrams included.
- e0d8798: `blueprint` now designs module boundaries: for a new system it balances the coupling between modules before it draws the change. It no longer writes design and test documents to `docs/design/`. This replaces the `modularity-design` skill, which is gone.
- e0d8798: `cleanup` now runs the `deslop-please` linter when it is installed, and treats module cycles, tangles, leaked fields and shallow modules as findings. If the linter is missing, it offers once to install it.
- 0f1c2a5: `/cleanup` now rewrites docstrings that are unclear, out of date or missing, with `/technical-writing`.
- a3d5895: `/cleanup` now also cleans up names and comments. It gives each concept one name everywhere, renames what does not explain itself, drops filler words, and keeps only the comments that say why. Names that outside code or stored data depend on are reported and left alone. It also finds one concept implemented more than once, even when the copies are written differently, and merges them only when they behave the same in every edge case.
- e0d8798: `code-review` now reviews on a third axis, Quality: bugs, security, load, missing tests, speed and unneeded code, each finding in plain English with its fix. It can also audit a whole repo or folder. This replaces the `ponytail-review` and `ponytail-audit` skills, which are gone; `ponytail` stays.
- e0d8798: New skill `/deepen`: it rewrites your prompt to ask for a deeper version of the task, done the way a top professional would, with the raw material, methods and independent proof named.
- 1bcaf88: Choose folders under the Pi Roam composer without sending a chat message. Pi CLI now finds projects by name with `/add-dir`.
- e0d8798: bdd now interviews you instead of writing the tests itself: it brings the situations, you pick each outcome from options, and it writes only your answers as Gherkin.
- c3d819a: `/implement` now builds a ticket that changes a screen with `/impeccable`.
- a132abc: The `e2e-test` skill is now `/irrefutable-proof`. It proves that a change works: it keeps the project's user journeys in `ai-docs/journeys.md`, hands the ones a change affects to a tester that never saw the code and uses the live app as a user would, tries to break each one, and ends with a verdict per journey and a list of surprises. `/e2e-test` is gone.
- 68d0ad0: New skills: `refactor-tests` pushes tests down the test pyramid and brings them up to the rules for their type, `ketchup` catches you up on a chat, and `irrefutable-formal-proof` sets up formal verification for a project, keeps it in step with the code, checks a recorded run of the code against a TLA+ model with `everystate`, and draws a TLA+ model or Lean 4 proof as a chart.
- 0699b62: Install Loom from Pi Roam’s Plugins page to use its skills and agent prompt templates.
- db3b188: `/refactor` now redesigns the code as if written from scratch today and aims to leave a maintainer less to hold in mind. It also reviews design principles and hidden state machines, checks the new design before it shows it, and reviews the result again after it applies the changes you approve.
- 0fe83e8: `/refactor` now reviews performance too: it works out the complexity of the heaviest code paths, researches current approaches online for the top five, and proposes the Pareto optimal design across speed, memory, I/O and how much a maintainer must hold in mind.
- e0d8798: `/refactor-tests` now runs mutation testing: it writes or tightens a test for every code change the tests failed to notice, and removes unit tests that notice none.
- 0fe83e8: /refactor opens with a wiring map of features and the files they touch, applies one change at a time on a new branch, rolls back any change that fails the tests or the build, and closes with a before and after map.
- cc31323: Use `/add-dir`, `/dirs` and `/rm-dir` to work across folders in Pi CLI and Pi Roam.
- e0d8798: New skill: `security-audit`, Cloudflare's vulnerability review and full audit workflow. It replaces `security-review`, which is removed.
- 6524ff0: New skill `/setup-loom`: it checks a repo for the agent setup, git hooks and Python or TypeScript checks that the other skills rely on, explains each missing part, and sets up the ones you pick. `/setup-matt-pocock-skills` now runs it.
- 9bd9df1: `/commit` no longer asks questions or runs the tests before it commits, and it writes the message in everyday words about what changed for users.
- 68d0ad0: New skill `stitch`: fuzz a library through its API with STITCH++, from writing the harness to triaging crashes and packaging reproducers.
- a48c1a3: `tdd` follows the test pyramid: each test is written at the lowest layer that can prove it, and the work ends on a pyramid check. It also writes property tests, stateful tests and API schema tests in any language, with Hypothesis and Schemathesis as the Python tools.
- 61bfe5d: `/teach` now explains a change or a part of your codebase: what it is, how it works, and why it was built that way, taken from the code and from the commit and pull request history. It gives the short answer first, goes deeper when you ask, and builds each diagram up one part at a time. It no longer runs a course of lessons and quizzes across sessions.
- 68d0ad0: write-readme, write-documentation and update-docstrings are merged into one skill, technical-writing. Call it for docs, READMEs, docstrings and code comments.
- 10dc66f: `/release` now stays with the pull or merge request after it opens it: it fixes failing checks, resolves conflicts, and shows you the review comments so you pick which ones it acts on, until the request is ready to merge. The description is a plain overview of what was added, changed, fixed, removed or broken, followed by a diagram and short steps that show how it works, with no ticket references. It no longer runs lint, type-check and tests itself, or asks before it commits: pre-commit hooks and CI do the checking.
- 68d0ad0: Add unslop, which cuts AI tells from any writing. technical-writing now finishes with it, and commit and release write their messages and requests by technical-writing's rules.

### Patch Changes

- 913ed4f: The Loom skills now install from claude.ai. The claude.ai sync skipped them because the two extensions kept their own `plugin.json`; their manifests now live in the marketplace.
- e0d8798: `modularity-review` works again: it now ships the Balanced Coupling reference it tells the agent to read, and it writes its output to a folder named after today's date.
- db3b188: `/refactor` no longer reviews tests. It still reviews general simplification, dependencies, patterns and types.
- e0d8798: `refactor-tests` finds test shortcuts (mocks, fixed sleeps, retries, raised timeouts) with the landmines Oxlint plugin, and names the two packages it installs: `oxlint` and `@interfere/landmines`.

## 2.1.0

### Minor Changes

- 35436c3: New skill `/reframe`, from pstack: it teaches you the expert terms for what you are building and rewrites your description with them.
- 1a0125f: `/cleanup` now also looks for custom code that a package or the platform already provides, needless wrappers, deep nesting, type casts and restating comments.

## 2.0.0

### Major Changes

- 7bc189b: Loom 2 replaces Loom 1.x and is not compatible with it. The old plugins and Pi packages are gone: uninstall them and install `loom`, or the roles you want, as the README describes.

### Minor Changes

- In Pi, Loom now loads eight packages from other authors at exact versions: subagents, web search, fuzzy file search, file rewind, autoresearch, ponytail mode, the ADHD-friendly reply mode and Claude subscription billing. The `i-have-adhd` skill is available in every host.

## 0.1.0

### Minor Changes

- 262ab01: Loom is rebuilt from scratch. One repo now installs the same skills, subagents, MCP servers, hooks and extensions in Claude Code, Copilot, Codex, Pi and OpenCode.
