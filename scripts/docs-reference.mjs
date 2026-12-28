import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import marketplace from "../.claude-plugin/marketplace.json" with { type: "json" };
import mcp from "../.mcp.json" with { type: "json" };
import hooks from "../hooks/hooks.json" with { type: "json" };
import lock from "../skills-lock.json" with { type: "json" };

function frontmatter(file) {
  const front = readFileSync(file, "utf8").match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
  const block = front.match(/^description:\s*[>|]-?\n((?:[ \t]+.*\n?)+)/m)?.[1];
  const inline = front.match(/^description:\s*(.*)$/m)?.[1] ?? "";
  const description = (block ?? inline)
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(["'])(.*)\1$/, "$2");
  return { description, userOnly: /^disable-model-invocation:\s*true$/m.test(front) };
}

function firstSentence(text) {
  const sentence = text.match(/^.*?[.:](?=\s|$)/)?.[0].replace(/[.:]$/, "") ?? text;
  if (sentence.length <= 180) return sentence;
  const cut = sentence.slice(0, 180);
  return `${cut.slice(0, cut.lastIndexOf(","))}, and more`;
}

const cell = (text) => text.replaceAll("|", "\\|");
const table = (head, rows) =>
  [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((row) => `| ${row.map(cell).join(" | ")} |`)].join("\n");

const alwaysOn = new Set(hooks.hooks.SessionStart.flatMap((group) => group.hooks).map((hook) => hook.command.split(" ").at(-1)));
const roleOf = (name) => marketplace.plugins.find((plugin) => plugin.skills?.includes(`./skills/${name}`))?.name ?? "";

const skills = readdirSync("skills").map((name) => {
  const { description, userOnly } = frontmatter(`skills/${name}/SKILL.md`);
  const source = lock.skills[name]?.source;
  const starts = alwaysOn.has(name) ? "On in every session" : userOnly ? "You type it" : "You or the agent";
  return [
    `\`/${name}\``,
    firstSentence(description),
    starts,
    roleOf(name) && `\`${roleOf(name)}\``,
    source ? `[${source}](https://github.com/${source})` : "Loom",
  ];
});

const subagents = readdirSync("agents").map((file) => [`\`${file.slice(0, -3)}\``, firstSentence(frontmatter(`agents/${file}`).description)]);
const servers = Object.entries(mcp.mcpServers).map(([name, server]) => [`\`${name}\``, server.url ?? [server.command, ...(server.args ?? [])].join(" ")]);
const hookRows = Object.entries(hooks.hooks).map(([event, groups]) => [
  `\`${event}\``,
  groups
    .flatMap((group) => group.hooks)
    .map((hook) => `\`${hook.command.split(" ").at(-1)}\``)
    .join(", "),
]);

mkdirSync("docs/reference", { recursive: true });

writeFileSync(
  "docs/reference/skills.md",
  `# Skills

Loom has ${skills.length} skills. Start one by typing its name after a slash, such as \`/commit\`.

This page lists them by name. For the order to use them in, see [How to build a feature with Loom](../guides/build-a-feature.md).

The columns mean the following:

- **Starts** says who starts the skill. The agent starts some skills by itself when the task fits. Loom loads a few in every session.
- **Role** names the [role](../roles.md) that holds the skill. Every skill is also in \`loom\`.
- **From** names the repository that Loom installs the skill from. Loom means that the skill is kept in the Loom repo itself.

${table(["Skill", "What it does", "Starts", "Role", "From"], skills)}

This page is built from each skill's own description. Regenerate it with \`npm run docs\`.
`,
);

writeFileSync(
  "docs/reference/parts.md",
  `# Subagents, MCP servers and hooks

Loom also brings the parts below. You get all of them with \`loom\` and with every [role](../roles.md). [What works where](../about-one-repo.md#what-works-where) says which agent supports which part.

## Subagents

A subagent is a helper agent that the main agent hands a task to. A skill starts each of these. You do not start them yourself.

${table(["Subagent", "What it does"], subagents)}

## MCP servers

An MCP server is a connection that lets the agent use an outside tool or service.

${table(["Server", "Where it runs"], servers)}

## Hooks

A hook is a script that runs by itself at a set moment. Each hook below loads one skill, so that the skill is on without you typing its name.

${table(["Moment", "Skills it loads"], hookRows)}

\`SessionStart\` runs when a session starts. \`SubagentStart\` runs when the agent starts a subagent. [Skills that are always on](../extras.md#skills-that-are-always-on) says how to turn one off.

This page is built from \`agents/\`, \`.mcp.json\` and \`hooks/hooks.json\`. Regenerate it with \`npm run docs\`.
`,
);
