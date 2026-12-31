import { type Context, type Ctx, forbidden, type JsonValue, type PersonId, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered } from "@earendil-works/pi-roam/v1/worker/harness";
import { asker, type ConversationApi } from "../../hosts/asker.ts";

export const forAsker =
  <Args extends object, Answer extends JsonValue>(call: (args: Args & { by: PersonId }, ctx: Ctx<PiRoamPrincipal>) => Promise<Answer>) =>
  async (args: Args, api: ConversationApi, context: Context) => {
    const by = await asker(api, context);
    if (by === null) throw forbidden("This works only while you answer a message from a person. Ask for a new message.");
    return answered(await chord((ctx) => call({ ...args, by }, ctx), context));
  };
