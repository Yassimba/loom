# Pipelines

Shows what runs, what failed and what needs you in the GitLab and GitHub projects you added to Pi. Each project also shows its last 28 days.

[See your pipelines and merge requests](https://yassimba.github.io/loom/guides/pi-roam/#see-your-pipelines-and-merge-requests) has the steps.

## Your data

- Pi's vault keeps your tokens, encrypted. They never reach a page or an agent.
- `yassimba.pipelines.json` in Pi's cache folder keeps what the page last showed, such as the names of your projects. You can delete it at any time.

## Test it

`npm test` needs `openssl`. It uses its own stand-ins for GitLab and GitHub. To save screenshots of the page, set `PIPELINES_SHOTS` to a folder.
