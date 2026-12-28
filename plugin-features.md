# Amp features that Roam lacks

Ideas for Roam plugins, from comparing [Amp's docs](https://ampcode.com/llms.txt) with Pi Roam 1.12.0 on 28 December 2026.

Amp's main pages were read closely and the rest skimmed. Roam was checked through its plugin docs and a code search, so a "missing" feature could exist under another name. Neither product was tested. [Radius](https://radius.earendil.com/docs.md) is Earendil's optional service for Pi; where it fills a gap, the text says so.

## Add first

1. **Notifications**: useful every day.
2. **Schedules**: work starts without you.
3. **A browser for the agent**: possibly through an existing MCP server.

## Most noticeable day to day

### 1. Machines in the cloud

- A fresh cloud machine per task (an "orb"), which keeps working while your laptop is closed
- Saved setups, so new machines start ready
- Cloud Macs for iOS and Mac builds
- "Boxes": always-on hosting for apps you built

**Roam today:** works on your Mac, SSH hosts, or machines linked through Radius. If Roam runs on an always-on server, closing your laptop doesn't matter.

Amp docs: [Orbs](https://ampcode.com/docs/orbs), [macOS Satellites](https://ampcode.com/docs/orbs/mac), [Boxes](https://ampcode.com/docs/boxes)

### 2. Work that starts by itself

- Schedules, such as "check for new errors every hour"
- Webhooks and GitHub events that start or wake an agent
- Starting work from Slack or Linear

**Roam today:** none found.

Amp docs: [Automations & Webhooks](https://ampcode.com/docs/orbs/automations)

### 3. Notifications and phone apps

- Alerts when an agent finishes or someone tags you
- iPhone, iPad, Android and Apple Watch apps, plus a Linux desktop app

**Roam today:** Mac and Windows apps, and a web page you can add to your phone's home screen. No notifications found.

Amp docs: [Apps](https://ampcode.com/docs/apps), [Multiplayer notifications](https://ampcode.com/docs/collaborate/multiplayer)

### 4. A browser for the agent

- Its own Chrome, with saved sign-ins
- A desktop you can watch and control
- Clicking on part of your running app to leave the agent a comment

**Roam today:** none found. It does have links to running apps (port forwards).

Amp docs: [Web Use](https://ampcode.com/docs/web-use), [Portals & Desktop](https://ampcode.com/docs/orbs/portals), [Feedback Widget](https://ampcode.com/docs/feedback-widget)

### 5. An assistant above your sessions

- Puck, which starts and tracks agents for you, also by voice call
- Spaces: one team chat that starts and follows many threads
- Dictation, and voice or video calls inside a thread

**Roam today:** agents can start subagents and message other sessions.

Amp docs: [Puck](https://ampcode.com/docs/puck), [Spaces](https://ampcode.com/docs/spaces), [Huddle](https://ampcode.com/docs/collaborate/huddle)

## Smaller gaps

### 6. Shipping code

- A **Ship** button that has the agent commit and push
- Reorganizing messy commits before you ship
- Live sync of the agent's changes to your local checkout

**Roam today:** shows changes and takes line comments. You ask the agent to commit.

Amp docs: [Shipping Changes](https://ampcode.com/docs/orbs/shipping)

### 7. Built-in connections

- GitHub, GitLab, Linear and Slack
- Google and Microsoft 365

**Roam today:** add services yourself through MCP servers.

Amp docs: [Integrations](https://ampcode.com/docs/integrations)

### 8. Organizing and sharing threads

- Labels, colors and snooze
- Public read-only links, and export to Markdown or JSON

**Roam today:** has pins, archive and search. Export is still being designed. With Radius, a published Pi session or report gets a link that can be public.

Amp docs: [Threads](https://ampcode.com/docs/threads)

### 9. Terminal and scripting

- An official terminal app and one-shot commands for scripts
- TypeScript and Python SDKs
- Editor connections, such as VS Code and Zed

**Roam today:** none found. Loom's terminal client (`tui/`) fills the terminal part. The separate `pi` CLI has scripting and an SDK, but it doesn't use Roam's sessions.

Amp docs: [CLI](https://ampcode.com/docs/cli), [SDK](https://ampcode.com/docs/sdk)

### 10. Company controls

- Company single sign-on, audit logs and usage limits
- Shared billing and accounts not tied to a person

**Roam today:** Radius adds usage reports, budgets, team billing and service accounts, but only for what goes through Radius. No company single sign-on or audit logs found.

Amp docs: [Workspaces](https://ampcode.com/docs/collaborate/workspaces)

### 11. Tagging people

- Typing `@Anna` invites her to the thread and notifies her

**Roam today:** `@Anna` only puts her name in the message. You share a link with her first.

Amp docs: [Multiplayer](https://ampcode.com/docs/collaborate/multiplayer)

## Not gaps

Roam also has subagents, image generation, skills, MCP, plugins, shared documents, live terminals, links to running apps, and cost per session.
