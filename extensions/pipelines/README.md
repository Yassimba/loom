# Pipelines

One page with what needs you, what runs, and how each project did in the last 28 days, over the projects you added to Pi that come from GitLab or GitHub.

[See your pipelines and merge requests](https://yassimba.github.io/loom/guides/pi-roam/#see-your-pipelines-and-merge-requests) has the steps.

## How it works

- `src/folders.ts` asks git for the remotes of the projects of Pi. Nothing outside those is shown.
- `src/gitlab.ts` and `src/github.ts` ask the sites, through `src/request.ts`, with a token you paste in the page. Both do what `src/forge.ts` says. Another kind of site is one more file like them.
- `src/reader.ts` keeps what was read, on the server. It reads when a page is open: your changes and the runs every 12 to 30 seconds, everybody's changes every 5 minutes, and what a project is called there every 15 minutes. Which projects Pi has it looks up each time. Each site is read on its own, so one that hangs holds up no other.
- Pipelines of your changes and the logs of what failed are read before somebody opens them, and the other logs as soon as a pipeline is open. `kept.ts` keeps them in the page, so that opening one again needs no answer.
- What was read is also kept in Pi's cache folder, as `yassimba.pipelines.json`, so that the page is full right after a start. You can delete it at any time.
- `src/need.ts` decides what a change needs, and from whom.
- `tokens.ts` keeps the tokens in Pi's vault. They never reach a page or an agent.
- Requests go through the proxy in `HTTPS_PROXY` of your login shell, if there is one. It must be an `http://` address: a SOCKS proxy does not work.

A page only names what the reader knows, and a merge names the commit the page showed.

## Test it

`npm test` plays GitLab and GitHub with a server of its own, and needs `openssl`. To keep pictures of the page, set `PIPELINES_SHOTS` to a folder.
