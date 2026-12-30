// Who works on a bead, as br keeps it: a chat of Pi is `pi-<its id>`. That is all that links the two.
const CHAT = /^pi-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;

export const actorOf = (session: string) => `pi-${session}`;
export const sessionIn = (assignee: string) => CHAT.exec(assignee)?.[1] ?? "";
