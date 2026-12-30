const CHAT = /^pi-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;

/** A bead has one assignee in br. Pi stores the other chats as labels with the same kind of name. */
export const actorOf = (session: string) => `pi-${session}`;
export const sessionIn = (assignee: string) => CHAT.exec(assignee)?.[1] ?? "";

const AGENT = /^(pi|claude|codex|opencode)-[0-9a-f-]{36}$/;
const NAMES: Record<string, string> = { pi: "Pi", claude: "Claude", codex: "Codex", opencode: "OpenCode" };
export const nameOf = (actor: string) => NAMES[AGENT.exec(actor)?.[1] ?? ""] ?? actor;
