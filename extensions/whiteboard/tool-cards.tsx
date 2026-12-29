import { agentTool, type FacetSelf } from "@earendil-works/pi-roam/v1";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type CardCall, type ItemCall, ThingItem, type ToolCard, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { type BoardId, BoardKind } from "./contract.ts";
import { messages } from "./messages.ts";

const WORDS = {
  make: ["madeSomething", "making"],
  look: ["looked", "looking"],
  draw: ["drew", "drawing"],
  change: ["changed", "changing"],
  erase: ["erased", "erasing"],
} as const;

export function boardToolCards(self: FacetSelf): void {
  for (const [tool, [done, running]] of Object.entries(WORDS)) {
    const label =
      (verb: typeof done | typeof running) =>
      ({ args }: CardCall) => {
        const items = args.kind === "object" ? (args.value.items ?? args.value.ids) : undefined;
        const extra = Array.isArray(items) ? { extra: messages.message("sentItems", items.length) } : {};
        return { kind: "tool" as const, verb: messages.message(verb), ...extra };
      };
    const card: ToolCard = {
      describe: label(done),
      running: label(running),
      summary: (count) => ({ message: messages.message("steps", count), count }),
    };
    toolCard(self, agentTool(BoardKind.name, tool), tool === "make" ? { ...card, standalone: true, item: Made } : card);
  }
}

/** The board a make made, to open from the transcript. */
function Made({ call }: { readonly call: ItemCall }) {
  const { t } = useMessages(messages);
  const board = madeBy(call);
  return board === undefined ? null : <ThingItem session={call.session} thing={board} said={t("made")} unseen={t("madeSomething")} />;
}

/** A finished script keeps only its calls' subjects; a call still running has its answer. */
function madeBy({ subject, output }: ItemCall): BoardId | undefined {
  if (typeof subject?.board === "string") return subject.board as BoardId;
  try {
    const { board } = JSON.parse(output ?? "null") as { readonly board?: unknown };
    return typeof board === "string" ? (board as BoardId) : undefined;
  } catch {
    return undefined;
  }
}
