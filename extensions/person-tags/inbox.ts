import {
  type Context,
  checkValue,
  type Host,
  type PiRoamPrincipal,
  Request,
  type RequestId,
  RequestInbox,
  type RequestView,
  type SessionId,
  type Static,
  sessionOf,
  untilAborted,
} from "@earendil-works/pi-roam/v1";
import { Tagged, TaggedElsewhere } from "./contract.ts";

type AnyHost = Host<PiRoamPrincipal>;
export type Tag = Pick<RequestView, "request" | "type" | "raisedAt"> & {
  session: SessionId;
  message: Static<typeof Tagged.input>;
  from?: { name: string; by: string; pi?: string } | undefined;
};

const PAGE = 100;

function tagOf({ request, type, place, asker, raisedAt, workspace, input }: RequestView): Tag[] {
  const tag = { request, type, raisedAt };
  if (type === Tagged.name && checkValue(Tagged.input, input) === undefined)
    return [
      {
        ...tag,
        session: sessionOf(workspace),
        message: input as Static<typeof Tagged.input>,
        from: { name: place.slice(place.lastIndexOf("›") + 1).trim(), by: asker },
      },
    ];
  if (type === TaggedElsewhere.name && checkValue(TaggedElsewhere.input, input) === undefined) {
    const { session, from, ...message } = input as Static<typeof TaggedElsewhere.input>;
    return [{ ...tag, session, message, from }];
  }
  return [];
}

export async function followTags(host: AnyHost, changed: (tags: Tag[]) => void, ctx: Context) {
  const inbox = await host.get(RequestInbox, {}, ctx);
  const read = async () => {
    const tags: Tag[] = [];
    for (let after: RequestId | undefined; ; ) {
      const { rows, next } = await inbox.actionablePage({ limit: PAGE, ...(after ? { after } : {}) }, ctx);
      tags.push(...rows.flatMap(tagOf));
      if (!next) return changed(tags);
      after = next;
    }
  };
  const watch = await inbox.revision.watch(ctx);
  try {
    watch.start(read);
    await read();
    await untilAborted(ctx);
  } finally {
    await watch.stop();
    inbox.release();
  }
}

export async function finish(host: AnyHost, request: RequestId, ctx: Context) {
  const open = await host.get(Request, { request }, ctx);
  try {
    await open.answer?.({ answer: {} }, ctx);
  } finally {
    open.release();
  }
}
