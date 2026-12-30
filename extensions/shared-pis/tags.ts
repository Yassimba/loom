import { type Context, type Host, type NativeWatchable, type PiRoamPrincipal, type RequestId, reportError, until } from "@earendil-works/pi-roam/v1";
import { RequestOutcomeOf } from "@earendil-works/pi-roam/v1/server";
import { NAME_MAX, Tagged, TagsElsewhere } from "../person-tags/contract.ts";
import { finish, followTags, type Tag } from "../person-tags/inbox.ts";
import type { Places } from "./shared-session.ts";

type AnyHost = Host<PiRoamPrincipal>;
/**
 * Puts the owner's tags on another Pi, `theirs`, in the Inbox here, until `ctx` ends. What they finish here is finished
 * there. A Pi may name any session, so a tag waits until `places` has its session on that Pi.
 */
export async function bringTags(mine: AnyHost, theirs: AnyHost, pi: string, places: NativeWatchable<Places>, ctx: Context) {
  const brought = new Set<RequestId>();
  const bring = async (tag: Tag) => {
    brought.add(tag.request);
    try {
      await until(places, (now) => now[tag.session] === pi, ctx);
      if (await finishedHere(mine, pi, tag, ctx)) await finish(theirs, tag.request, ctx);
    } catch (error) {
      if (ctx.abortSignal?.aborted) return;
      // The next change of their Inbox tries again.
      brought.delete(tag.request);
      reportError("shared-pis: can't bring a tag to the Inbox", error, ctx);
    }
  };
  await followTags(
    theirs,
    (tags) => {
      // Only of sessions there: two Pis of one owner would hand each other the same tag for ever.
      for (const tag of tags) if (tag.type === Tagged.name && !brought.has(tag.request)) void bring(tag);
    },
    ctx,
  );
}

/** Puts `tag` in the Inbox here and waits for its end; whether the owner ended it. One put there before is found again. */
const finishedHere = (mine: AnyHost, pi: string, { request, session, message, from }: Tag, ctx: Context) =>
  mine.root(async (root) => {
    const inbox = await root.get(TagsElsewhere, {});
    const { name = "", by = "" } = from ?? {};
    const input = { ...message, session, from: { pi, name: name.slice(0, NAME_MAX), by: by.slice(0, NAME_MAX) } };
    const raised = await inbox.raise({ input, key: `${pi}:${request}` }, root);
    inbox.release();
    const { outcome } = await root.get(RequestOutcomeOf, { request: raised });
    const { kind } = await until(outcome, (now) => now.kind !== "open", root);
    return kind === "resolved" || kind === "declined";
  }, ctx);
