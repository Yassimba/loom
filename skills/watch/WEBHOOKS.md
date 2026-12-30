# Add a webhook to a source

Each command prints the id that removing it needs. Keep only the events that change what the check lists.

## GitHub

For a pull request, these events. For issues, only `issues`.

```bash
gh api repos/<owner>/<repo>/hooks --jq .id -f name=web -F active=true \
  -f 'config[url]=<address>' -f 'config[content_type]=json' \
  -f 'events[]=check_run' -f 'events[]=status' -f 'events[]=pull_request' \
  -f 'events[]=pull_request_review' -f 'events[]=pull_request_review_comment' \
  -f 'events[]=pull_request_review_thread' -f 'events[]=issue_comment'
gh api -X DELETE repos/<owner>/<repo>/hooks/<id>
```

## GitLab

`<project>` is its path, URL-encoded. For a merge request, the events `pipeline_events`, `merge_requests_events` and `note_events`. For issues, `issues_events`.

```bash
glab api --hostname <host> projects/<project>/hooks -f url=<address> -F push_events=false \
  -F pipeline_events=true -F merge_requests_events=true -F note_events=true | jq .id
glab api --hostname <host> -X DELETE projects/<project>/hooks/<id>
```

GitLab turns a webhook off after 40 failed calls in a row, such as while the computer sleeps. The schedule still finds everything. A test call that arrives turns it on again:

```bash
glab api --hostname <host> -X POST projects/<project>/hooks/<id>/test/<event>
```
