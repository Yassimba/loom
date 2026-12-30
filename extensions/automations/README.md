# Automations

Ask your agent to do something every day, at a set time, or when another service calls a webhook.

[Let work start by itself](https://yassimba.github.io/loom/guides/pi-roam/#let-work-start-by-itself) has the steps.

Runs go through [OpenWorkflow](https://openworkflow.dev), which saves each finished step in SQLite. After a restart, a run goes on where it stopped.

The run days are drawn by [ECharts](https://echarts.apache.org). `vendor/` has only the parts they use; `npm run build -w automations` makes it anew.
