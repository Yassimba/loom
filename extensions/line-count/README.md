# Line count

Gives your agent the tool `count_lines`, which counts lines with
[tokei](https://github.com/XAMPPRocky/tokei), and tells it to use that tool
for every line count it gives you. It works in Pi and Pi Roam.

Install tokei on the machine your agent works on:

| System         | Command                                                           |
| -------------- | ----------------------------------------------------------------- |
| macOS          | `brew install tokei`                                              |
| Windows        | `winget install XAMPPRocky.tokei` or `scoop install tokei`        |
| Linux          | `pacman -S`, `dnf install`, `apk add` or `zypper install` `tokei` |
| Any, with Rust | `cargo install tokei`                                             |

Without tokei, the tool answers with these commands and gives no number.

Your agent can ask it four things, alone or combined:

| Option     | What it does                                                            |
| ---------- | ----------------------------------------------------------------------- |
| `paths`    | Counts only these files and folders                                     |
| `exclude`  | Leaves files out, with patterns as in `.gitignore`                      |
| `since`    | Counts what changed since a commit, tag or branch, instead of all lines |
| `detailed` | Also gives the lines per folder, and the 10 largest files or changes    |

It counts every file that git does not ignore. That includes hidden files such
as a CI workflow, so a number can be higher than when you run `tokei` yourself:
that is the same as `tokei --hidden`. Files that tokei can't read, such as a
`LICENSE` or an image, are in none of the numbers, and the answer names them.

## Your own code and the rest

The answer keeps code that nobody wrote in your project apart: folders such as
`vendor`, `node_modules` and `dist`, lock files, and generated files such as
`*.min.js`. To mark more, or to take a mark away, use the same lines in
`.gitattributes` that GitHub uses for its language statistics:

```gitattributes
skills/imported/** linguist-vendored
src/api/client.ts linguist-generated
dist/** -linguist-vendored
```

## Changed lines

With `since`, the answer has two parts:

- From git: the lines added and removed. An edited line counts as both.
- From tokei: how many lines of code, comments and blanks each language grew or
  shrank. tokei has no option for this, so the tool counts the changed files
  before and after, in a temporary folder.
