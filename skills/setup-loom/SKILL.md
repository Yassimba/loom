---
name: setup-loom
description: Set up this machine and repo for the loom skills. Use when the user wants loom set up, or when another skill sends them here.
---

# Setup loom

1. **Check** every part below that fits the repo.
2. **Explain and offer**, one group at a time. For each missing part, say with `/write-simply` what it does and what goes wrong without it. Then ask which parts of the group to set up.
3. **Set up** each picked part by the README of its link. A part that needs a credential goes through `/wizard`.

Done when every part holds or the user declined it.

## Agent

- **RTK:** `rtk gain` prints its savings dashboard. https://github.com/rtk-ai/rtk
- **Issue tracker:** `AGENTS.md` points at `ai-docs/agents/issue-tracker.md`, written from the template of the tracker the user picks: [Beads](issue-tracker-beads.md) (https://github.com/Dicklesworthstone/beads_rust), [GitHub](issue-tracker-github.md), [GitLab](issue-tracker-gitlab.md) or [local files](issue-tracker-local.md). With Beads, `br ready` runs clean in the repo and [`bv`](https://github.com/Dicklesworthstone/beads_viewer) is installed.
- **Domain docs:** `AGENTS.md` points at `ai-docs/agents/domain.md`, a copy of [domain.md](domain.md).
- **Agent docs:** `.gitignore` covers `ai-docs/`, and `AGENTS.md` sends ADRs to `ai-docs/adr/`.
- **Secrets:** `secretspec.toml` declares each secret of the repo, and a provider holds the values: the repo has no `.env`. https://github.com/cachix/secretspec
- **Permissions:** the agent settings deny reading `.env` and secrets files, `git push --force`, `git reset --hard`, `git clean`, and each way around the hooks: `--no-verify`, `git commit -n`, `SKIP=`, `PREK_SKIP=` and `core.hooksPath`.
- **Guardrail rule:** `AGENTS.md` says a guardrail goes off or gets weaker only with its reason in a comment beside it: a rule, a limit, a layer, an inline ignore.
- **SonarQube:** only when the repo has a `sonar-project.properties`: the agent has the SonarQube MCP. https://github.com/SonarSource/sonarqube-mcp-server
- **Archi:** only when the repo has a `.archimate` model: Archi has the MCP Server plug-in, and the agent has its MCP at `http://127.0.0.1:18090/mcp`. https://github.com/fanievh/archi-mcp-server

## Hooks

[prek](https://github.com/j178/prek) runs each check below from `prek.toml`, the slow ones on `pre-push`. Installing the dependencies installs the hooks.

- **Leaks:** [gitleaks](https://github.com/gitleaks/gitleaks).
- **Commit check:** a `commit-msg` hook refuses a subject that is not a conventional commit. https://github.com/espressif/conventional-precommit-linter
- **Security scan:** [Semgrep](https://github.com/semgrep/semgrep).
- **Own rules:** Semgrep also runs the repo's own rules from `.semgrep/`, each with a test file beside it. `/never-again` adds one each time the user corrects the agent.
- **Tests:** the test suite, with a coverage floor that fails the run. Ask the user for the floor.
- **Pipeline scan:** only when the repo has `.github/workflows/`: [zizmor](https://github.com/zizmorcore/zizmor).
- **Verify:** one command runs every check of this file. The `pre-push` hook and the pipeline both run it.
- **Branch protection:** the default branch takes a change only through a pull request whose pipeline ran Verify green.

## Python

- **Lint and format:** [ruff](https://github.com/astral-sh/ruff) with `select = ["ALL"]`.
- **Types:** [ty](https://github.com/astral-sh/ty) with `all = "error"`.
- **Complexity:** [complexipy](https://github.com/rohaquinlop/complexipy) with a limit.
- **Unused code:** [deptry](https://github.com/fpgmaas/deptry) for dependencies, [vulture](https://github.com/jendrikseipp/vulture) for dead code.
- **Layers:** [tach](https://github.com/tach-org/tach) fails an import that breaks the layers of the code. Ask the user for the layers.
- **Speed:** [pytest-benchmark](https://github.com/ionelmc/pytest-benchmark) on `pre-push` compares each benchmark with a saved baseline and fails past an allowed slowdown. Ask the user for the code to benchmark and the slowdown. A baseline holds for one machine, so it stays out of git.
- **Lockfile:** `uv lock --check`.
- **Audit:** `uv audit --locked`.
- **Cooldown:** `exclude-newer = "2 days"` under `[tool.uv]`.

## TypeScript

- **Lint and format:** [oxlint and oxfmt](https://github.com/oxc-project/oxc). oxlint has every category but `nursery` at `error`, `typeAware` on, and `reportUnusedDisableDirectives` at `error`.
- **Types:** `tsc`, or `vue-tsc` in a Vue repo, with `strict` and `noUncheckedIndexedAccess`.
- **Complexity:** the oxlint `complexity` rule with a limit.
- **Unused code:** [knip](https://github.com/webpro-nl/knip).
- **Layers:** [eslint-plugin-boundaries](https://github.com/javierbrea/eslint-plugin-boundaries) fails an import that breaks the layers of the code. Ask the user for the layers.
- **Lockfile:** `pnpm install --frozen-lockfile`.
- **Audit:** `pnpm audit`.
- **Cooldown:** `minimumReleaseAge: 2880` in `pnpm-workspace.yaml`.
