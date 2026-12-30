# How to work in more than one folder

A session works in one folder. If your task also needs another project, such as
a backend next to a frontend, add its folder to the session.

## In Pi Roam

1. In an existing session, click the folder icon below the message box. The
   number beside it counts the added folders.
2. Pick one of your projects, or search for a folder by name. You can also enter
   a full path, or click the folder icon in the search field to browse.
3. If Roam asks, choose who gets it: **This session**, or **Every session in**
   your project, which includes the sessions you start later. Roam asks only in a
   project you may edit.

To give a session's folder to the whole project, search for it and add it again.

To remove a folder, click its ×. If it belongs to the project, every session in
that project loses it.

The folders stay after you uninstall Loom, so remove them first if your agents
should no longer see them. Roam keeps them as instructions, named
**Loom · Session folders** and **Loom · Project folders**.

## In Pi and the Loom terminal client

Type these commands in the session:

| Command               | What it does           |
| --------------------- | ---------------------- |
| `/add-dir ../backend` | Adds a folder by path  |
| `/add-dir website`    | Finds a folder by name |
| `/dirs`               | Lists the added folders |
| `/rm-dir backend`     | Removes a folder       |

In a project you may edit, the terminal client also asks whether the folder is
for this session or for the whole project. In Pi, it is always for the session.

Pi finds a folder by name up to two levels below `~/Projects`. If you have
[zoxide](https://github.com/ajeetdsouza/zoxide), a tool that remembers your
folders, Pi also finds those.

## What stays the same

The session keeps its working folder and its permissions. Removing a folder
from the session never deletes files.
