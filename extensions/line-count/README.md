# Line count

Your agent counts lines with [tokei](https://github.com/XAMPPRocky/tokei)
instead of guessing. It works in Pi and Pi Roam.

First install tokei on the machine your agent works on:

| System         | Command                                                           |
| -------------- | ----------------------------------------------------------------- |
| macOS          | `brew install tokei`                                              |
| Windows        | `winget install XAMPPRocky.tokei` or `scoop install tokei`        |
| Linux          | `pacman -S`, `dnf install`, `apk add` or `zypper install` `tokei` |
| Any, with Rust | `cargo install tokei`                                             |

Then ask how many lines something has. Your agent uses the tool `count_lines`,
with these options:

| Option     | What it does                                               |
| ---------- | ---------------------------------------------------------- |
| `paths`    | Counts only these files and folders                        |
| `exclude`  | Leaves out files, with patterns as in `.gitignore`         |
| `since`    | Counts only changes since a commit, tag or branch          |
| `detailed` | Adds lines per folder, and the 10 largest files or changes |

The tool counts every file that git does not ignore. That includes hidden
files, as with `tokei --hidden`. It can't count files such as a `LICENSE` or an
image, and lists them separately.

## Your own code and the rest

The tool counts vendored folders (`vendor`, `node_modules`, `dist`), lock files
and generated files (`*.min.js`) apart from your own code. To change what
counts as your own, use GitHub's marks in `.gitattributes`:

```gitattributes
skills/imported/** linguist-vendored
src/api/client.ts linguist-generated
dist/** -linguist-vendored
```

## Changed lines

With `since`, the answer has two parts:

- The lines added and removed. An edited line counts as both.
- How many lines of code, comments and blanks each language gained or lost.
