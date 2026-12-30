// A bead as an agent reads it when a message names it.
type Shown = {
  title: string;
  status: string;
  priority: number;
  issue_type: string;
  description?: string;
  acceptance_criteria?: string;
  design?: string;
  notes?: string;
  comments?: { author: string; text: string }[];
};

/** `cut`: not all of it fits in `budget`. */
export function briefOf(json: string, budget: { readonly bytes: number; readonly lines: number }) {
  const [bead] = JSON.parse(json) as Shown[];
  if (!bead) return undefined;
  const parts = [
    ["Description", bead.description],
    ["Acceptance criteria", bead.acceptance_criteria],
    ["Design", bead.design],
    ["Notes", bead.notes],
    ["Comments", bead.comments?.map(({ author, text }) => `${author}: ${text}`).join("\n\n")],
  ].flatMap(([title, text]) => (text ? [`## ${title}\n\n${text}`] : []));
  const whole = parts.join("\n\n") || "(no description)";
  const lines = whole.split("\n").slice(0, budget.lines).join("\n");
  // `stream` leaves out a character that is cut in half.
  const text = new TextDecoder().decode(new TextEncoder().encode(lines).subarray(0, budget.bytes), { stream: true });
  const attributes = [
    ["title", bead.title],
    ["type", bead.issue_type],
    ["status", bead.status],
    ["priority", `P${bead.priority}`],
  ] as [string, string][];
  return { attributes, text, cut: text !== whole };
}
