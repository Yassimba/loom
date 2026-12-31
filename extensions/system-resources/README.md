# System resources

Shows under the message field how busy the computer is that Pi Roam runs on.

[See how busy the computer is](https://yassimba.github.io/loom/guides/pi-roam/#see-how-busy-the-computer-is) says what you see.

[`systeminformation`](https://github.com/sebhildebrandt/systeminformation) (MIT) measures CPU, memory, network and programs on macOS, Windows and Linux. It loads a file for each system with `import()`, which Roam can't bundle, so `package.json` lists it under `chord.external`.
