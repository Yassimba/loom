# Add a webhook to a source

Each command prints the id that removing it needs. Keep only the events that change what the check lists.

## GitHub

Events: `check_run` and `status` for checks, `pull_request`, `pull_request_review`, `pull_request_review_comment`, `pull_request_review_thread` and `issue_comment` for a request, `issues` for issues.

```bash
gh api repos/<owner>/<repo>/hooks --jq .id -f name=web -F active=true \
  -f 'config[url]=<address>' -f 'config[content_type]=json' -f 'events[]=<event>'
gh api -X DELETE repos/<owner>/<repo>/hooks/<id>
```

## GitLab

`<project>` is its path, URL-encoded. Events: `pipeline_events`, `merge_requests_events`, `note_events` for comments, `issues_events`.

```bash
glab api --hostname <host> projects/<project>/hooks -f url=<address> -F push_events=false -F <event>=true | jq .id
glab api --hostname <host> -X DELETE projects/<project>/hooks/<id>
```

GitLab turns a webhook off after 40 failed calls in a row, such as while the computer sleeps. The schedule still finds everything. A test call that arrives turns it on again:

```bash
glab api --hostname <host> -X POST projects/<project>/hooks/<id>/test/<event>
```
