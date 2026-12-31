import { arr, described, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { ConversationId, Tx } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import type { Catalog } from "./catalog.ts";
import { checkCard, screenshotsIn } from "./check-card.ts";
import { askedParts, guideFor, PART_NAMES } from "./guide.ts";
import { CardShown, DRAW_TOOL, GuideRead, type Owner } from "./own.ts";
import { keepPictures, type PictureStore, pathsIn } from "./pictures.ts";

const PAGE = 32;

export const instructions = ({ instructions }: Pick<Catalog, "instructions">) =>
  `${DRAW_TOOL}: answer with an interactive card in the chat, drawn in seconds. User compares, chooses, plans, ticks off, fills in, calculates, reads numbers or follows steps→card, no Markdown table, checklist or question list instead. You need a decision or details from the user→card with the options. Amount or choice still open→Slider, Input or Select that recalculates, not a table of cases. Numbers over time→Chart. One fact, or a sentence or two does it→just write. Page they keep beside the chat, or a game→HTML widget, not a card.
First call {parts: ["Table", "Badge"]}, everything the card needs → how to write it. Second call {card} → drawn. Always included: Col Row Card Title Text Button. Others: ${PART_NAMES.join(" ")}. Not parts but ask the same way: lists → card adds, removes, ticks, filters or sorts items. stats → groups, averages, percentages, finance, units. dates → date maths. text → plurals, durations, splitting.${instructions && `\n${instructions}`}`;

const DRAWN = "Shown to the user. Don't repeat its content in text. Clicks and form answers arrive as the user's message, so end your turn";

export const drawTool = (catalog: () => Catalog, store: () => PictureStore | undefined) =>
  defineTool({
    name: DRAW_TOOL,
    // Called directly, not from a script, where a card's quotes and dollar signs would need escaping.
    direct: true,
    description: '{parts: ["Table", "Badge"]}→how to write a card with them. {card}→drawn in the chat',
    parameters: obj({
      parts: opt(described(arr(str()), "Names of all parts the card needs. New ones only, on later cards")),
      card: opt(described(str({ min: 1, max: 60_000 }), "openui-lang program")),
    }),
    structuredOutputSchema: str(),
    async execute({ card, parts }, api, context) {
      const current = catalog();
      const pictures = async (card: string) => {
        const open = store();
        if (!api.env || !open) throw new Error("Screenshot needs a chat that works on a computer");
        const kept = await keepPictures(pathsIn(card), conversationKey(api.conversationId), api.env, open, context);
        const missing = screenshotsIn(card, current).filter((path) => !kept.pictures.files[path]);
        return { ...kept, problems: missing.map((path) => `Screenshot: can't use ${path}: ${kept.why[path] ?? "not a png, jpg, webp or gif"}`) };
      };
      if (card !== undefined) {
        const problems = checkCard(card, current);
        const from = usedFrom(card, current);
        const kept = problems.length === 0 && "Screenshot" in from ? await pictures(card) : undefined;
        problems.push(...(kept?.problems ?? []));
        const read = await api.commit(async (tx) => {
          if (problems.length > 0) return (await guideRead(tx, api.conversationId)).any;
          await tx.appendEntry(CardShown, api.conversationId, { data: { card, from, ...(kept && { pictures: kept.pictures }) } });
          return true;
        }, context);
        if (problems.length > 0) {
          const list = problems.map((problem) => `- ${problem}`).join("\n");
          throw new Error(`Not shown, fix and send the whole card again:\n${list}${read ? "" : "\nYou haven't asked for any parts yet. Do that first"}`);
        }
        return answered(DRAWN);
      }
      if (!parts) throw new Error("Give parts to learn how to write a card, or card to draw one");
      const asked = askedParts(parts, current);
      if (asked.unknown.length) throw new Error(`No such part: ${asked.unknown.join(", ")}. The names are in your instructions`);
      const text = await api.commit(async (tx) => {
        const read = await guideRead(tx, api.conversationId);
        await tx.appendEntry(GuideRead, api.conversationId, { data: { parts: asked.parts } });
        return guideFor(asked.parts, read, current);
      }, context);
      return answered(text || "You already have these, earlier in this chat");
    },
  });

export function usedFrom(card: string, { entries }: Catalog): Record<string, Owner> {
  const words = new Set(card.match(/\w+/g));
  return Object.fromEntries([...entries].flatMap(([name, { from }]) => (words.has(name) ? [[name, from]] : [])));
}

async function guideRead(tx: Tx, conversationId: ConversationId) {
  const parts = new Set<string>();
  let any = false;
  let page = await tx.scanEntries({ conversationId }, PAGE);
  for (;;) {
    for (const entry of page.items) {
      if (GuideRead.is(entry)) {
        any = true;
        for (const part of entry.data.parts) parts.add(part);
      }
      if (entry.head) return { any, parts };
    }
    if (!page.next) return { any, parts };
    page = await tx.scanEntries({ conversationId }, PAGE, page.next);
  }
}
