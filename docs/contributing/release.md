# Release Loom

Releases are made by [Changesets](https://changesets.dev). Never edit a
`version` or a `CHANGELOG.md` by hand.

1. With a change that users will notice, add a changeset and commit it with
   the change. `npx changeset` asks for the package, the bump and one line for
   users. It needs an interactive terminal, so an agent writes the file
   itself, as `.changeset/<any-name>.md`:

   ```md
   ---
   "@yassimba/loom": patch
   ---

   One line for users; it becomes the changelog entry.
   ```

   - The name is `@yassimba/loom` or the `name` in the extension's `package.json`. List
     several packages one per line.
   - `patch` is a fix, `minor` adds something, `major` makes users change
     something.
   - Refactors, tests and CI changes need no changeset.
   - `npx changeset status` shows what is pending.
2. The Release workflow keeps a pull request named "Version Packages" open. It
   holds the new versions and changelogs.
3. Merge that pull request to release. Each package gets a GitHub release, and
   each extension is published to npm.

OpenCode gets Loom from npm as `@yassimba/loom`. It cannot install from
GitHub: npm prepares a git package that has `workspaces` by running itself, and
inside OpenCode that starts `opencode`. When OpenCode needs a new file or
folder, add it to `files` in `package.json`. Pi installs Loom from GitHub, so
never tell people to install the npm package in Pi: its paths into
`node_modules` do not exist there.

The terminal client in `tui/` is `@yassimba/loom-tui` on npm. It is no
workspace, because Pi installs the dependencies of every workspace with Loom.
It has no version of its own: the Release workflow publishes it with the
version of `@yassimba/loom`, so its changesets name that package.

Do not rename `release.yml`: npm trusts the workflow by its file name.

The ruleset of `main` on GitHub requires the jobs `check`, `tui` and `beads` of
`ci.yml` by name, the last two on `ubuntu-latest` and `windows-latest`. Change
the ruleset together with a job's name or `matrix`, or every pull request waits
forever for a job that no longer runs.
