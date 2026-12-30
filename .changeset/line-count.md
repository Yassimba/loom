---
"@yassimba/loom": minor
---

In Pi and Pi Roam, your agent now counts lines with [tokei](https://github.com/XAMPPRocky/tokei) whenever it tells you how many lines something has, or how many you changed since a commit or branch. It tells your own code from vendored, generated and lock files, and can break the count down over folders. It works on macOS, Linux and Windows; install tokei first, for example with `brew install tokei` or `winget install XAMPPRocky.tokei`.
