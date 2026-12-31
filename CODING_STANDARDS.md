# Coding standards

For whoever reviews a change. These are judgement calls: what a tool can check
belongs in Biome or a test, not here.

## Code

- **One home.** Before a helper, list or rule is added, the reviewer finds the
  one that already does it. A second copy, also in a test, is a finding.
- **`src/` knows no host.** Logic sits in an extension's `src/`. The host files
  (`pi.ts`, `web.tsx`, `server.ts`, `worker.ts`) only pass calls on.
- **A comment explains what we cannot change**, such as a quirk of Roam, a
  browser or a library, and says what goes wrong without the code. Anything else
  is solved with a clearer name.

## Tests

- **Wait for a state, not for time.** A test waits until the page or server
  shows what it needs, and that includes the end of an animation or a load. A
  fixed delay or a longer time limit passes here and fails on CI.
- **Runs on any computer.** The name of the person or computer, the width of a
  font, the path separator and the speed of the machine all differ on CI.
- **Shows what the person sees.** A change to the interface has a test on what is
  visible, not only on the state behind it.
- **Leaves nothing behind.** A test that fails must not make the next one fail.

## Words that people or agents read

- An error names what is wrong and what to do next.
- A tool that can succeed without doing what was asked says so, or refuses.
