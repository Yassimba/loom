# How to work in more than one folder

A session works in one folder. If your task also needs another project, such as
a backend next to a frontend, add its folder to the session.

## In Pi Roam

In an existing session, click the folder icon below the composer, next to the
computer icon. The number beside it counts the added folders.

1. Pick a folder. Your other Pi Roam projects on the same machine are listed
   there. For a folder that is no project, search for its name, enter its full
   path, or click the folder icon in the search field to browse.
2. Choose who gets it: **This session**, or **Every session in** your project,
   which includes the sessions you start later.

To give a session's folder to the whole project, search for it, click it and
choose the project. To remove a folder, click its ×. Removing a project's folder
removes it from every session of that project.

You choose only in a session that belongs to a project you may edit. In any
other session, the folder goes to that session.

Adding or removing sends no chat message. Roam stores the paths as instructions:
**Loom · Session folders** in the session and **Loom · Project folders** in the
project. A path is not tied to a machine, so a project's sessions on another
machine get the same path.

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

In a project you may edit, the terminal client also asks whether the folder is
for this session or for every session in the project. It keeps the folders in the
same instructions as Pi Roam, so both show the same ones. In Pi, a folder is
always for the session.

Pi suggests local folders and projects up to two levels below `~/Projects`. If
you have [zoxide](https://github.com/ajeetdsouza/zoxide), a tool that remembers
your folders, Pi also suggests recent ones. Pi saves the paths on the session
branch.

## What stays the same

The session keeps its working folder and its permissions. Removing a folder
from the session never deletes files.
