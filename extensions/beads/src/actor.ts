// Who works on a bead, as br keeps it: a chat of Pi is `pi-<its id>`. That is all that links the two.
const CHAT = /^pi-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;

/** A bead has one assignee. Every other chat on it is a label of the same form. */
export const actorOf = (session: string) => `pi-${session}`;
export const sessionIn = (assignee: string) => CHAT.exec(assignee)?.[1] ?? "";

const AGENT = /^(pi|claude|codex|opencode)-[0-9a-f-]{36}$/;
const NAMES: Record<string, string> = { pi: "Pi", claude: "Claude", codex: "Codex", opencode: "OpenCode" };
/** What people call them: an agent without the id of its chat. */
export const nameOf = (actor: string) => NAMES[AGENT.exec(actor)?.[1] ?? ""] ?? actor;
