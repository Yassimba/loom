# How to work in more than one folder

A session works in one folder. If your task also needs another project, such as
a backend next to a frontend, add its folder to the session.

## In Pi Roam

In an existing session, click **Folders +** below the composer.
Search for a project by name, enter its full path, or browse the machine.
Click a result to add it. Open **Folders** again to remove it. Neither action
sends a chat message. Roam stores the paths in the session's **Loom · Session
folders** instructions.

These instructions remain after you uninstall Loom. If you no longer want the
agent to see the folders, remove them before you uninstall.

## In Pi and the Loom terminal client

Type these commands in the session. `/add-dir` adds a folder by path or by
name, `/dirs` lists the added folders, and `/rm-dir` removes one:

```text
/add-dir ../backend
/add-dir website
/dirs
/rm-dir backend
```

The terminal client keeps the folders in the same instructions as Pi Roam.

Pi suggests local folders and projects up to two levels below `~/Projects`. If
you have [zoxide](https://github.com/ajeetdsouza/zoxide), a tool that remembers
your folders, Pi also suggests recent ones. Pi saves the paths on the session
branch.

## What stays the same

The session keeps its working folder and its permissions. Removing a folder
from the session never deletes files.
