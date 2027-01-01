# Loom guide

Shows people what they can do with Loom in Pi Roam, and what is new after an update.
What people see is described in [Use Loom in Pi Roam](../../docs/guides/pi-roam.md).

## Keep it up to date

All text about features is in `src/features.ts`:

- `GOALS`: what people can do, sorted by what they want. A test fails if a plugin of
  Loom is missing here.
- `STEPS`: the three things to try first. They must work without a project or code.
- `NEWS`: the biggest changes of the next release, at most three. Replace them before
  a release, and give each a new `id`. Pi remembers the ids that a person saw. Write
  for a beginner, in one or two short sentences.

Below the news is every version since 3.0.0, the first one for Pi. The texts up to
3.21.2 are in `src/history.ts`. Later versions come from `CHANGELOG.md`, without the
changes of other apps. So write a changeset for Pi in one to three short sentences, the
way you would tell a friend who is new to Pi. Read it out loud to check.

## How it finds an update

Pi looks for updates of plugins once a day. That is too slow for this, and it counts
each change on `main`, not only releases. So `src/releases.ts` reads the version in
`package.json` on GitHub every 10 minutes, while someone has a page open. **Update**
then uses Pi's own update. `test/update.test.ts` updates a small copy of Loom for real.

## How it knows that a step is done

Pi has no event for this, so `help.tsx` looks at the page: a click in a card, or a
sent message with an annotation or a skill. `test/page.test.ts` does all three steps in
a real browser and needs Node 26.
