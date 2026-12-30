import { Button } from "@earendil-works/elanor-react";
import { type Context, type FacetSelf, mayMake, PI_WORKSPACE, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  type Command,
  command,
  ErrorLine,
  GroupIcon,
  LockIcon,
  pageHold,
  useAction,
  useCommand,
  useHost,
  useLinks,
  useMessages,
  useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailActions, type RailAction } from "@earendil-works/pi-roam/v1/web/coding";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useEffect } from "react";
import { messages } from "./messages.ts";
import { sharedPis as plugin } from "./plugin.ts";
import styles from "./private.module.css";

const New: Command = { id: plugin.id("new-private"), title: messages.message("newPrivate"), icon: LockIcon };
const Hide: Command = {
  id: plugin.id("make-private"),
  title: messages.message("makePrivateCommand"),
  searchTerms: [messages.message("hideSession")],
  icon: LockIcon,
};
const Share: Command = { id: plugin.id("share-again"), title: messages.message("shareAgainCommand"), icon: GroupIcon };

export function privateSessions(self: FacetSelf) {
  for (const each of [New, Hide, Share]) command(self, each);
  pageHold(self, Commands);
  self.contribute(CodingRailActions, [rowAction(true), rowAction(false)]);
}

let hostSharingAll: ReturnType<typeof useHost> | undefined;

/** A sidebar menu item. **Threads** and **Pinned** don't know if a session is private, so they show both items. */
function rowAction(hide: boolean): RailAction {
  return {
    id: plugin.id(hide ? "make-private-row" : "share-again-row"),
    title: messages.message(hide ? "makePrivate" : "shareAgain"),
    order: 61,
    icon: hide ? LockIcon : GroupIcon,
    appliesTo: (row) =>
      hostSharingAll !== undefined &&
      row.kind === "workspace" &&
      row.workspaceKind === SessionWorkspace.name &&
      row.presence.kind === "present" &&
      row.access?.private !== hide,
    run: async (row, context) =>
      hostSharingAll?.root(async (ctx) => {
        const place = withTicks(await ctx.get(Workspace, { workspace: row.workspace }), "share");
        if (!place) throw Error("Only an Admin of this session can change who sees it.");
        await place.setPrivate({ private: hide }, ctx);
      }, context),
  };
}

const INFO = ["info"] as const;
const MAKES = ["makes"] as const;
const NOTHING = [] as const;

function useShown() {
  const route = useRoute();
  const shown = useWorkspace(route.kind === "target" || route.kind === "at" ? route.target.workspace : PI_WORKSPACE, INFO);
  return shown.kind === "ready" ? shown.held : undefined;
}

function useNew() {
  const { t } = useMessages(messages);
  const links = useLinks();
  const action = useAction();
  const info = useShown()?.data.info;
  const project = useWorkspace(info?.kind === SessionWorkspace.name ? (info.parent ?? undefined) : info?.workspace, MAKES);
  const place = project.kind === "ready" ? project.held : undefined;
  const make = place && mayMake(place.data.makes, SessionWorkspace) ? place.can.make : undefined;
  const run =
    make &&
    (async () => {
      const input = { shared: false, nameFromFirstMessage: true };
      const made = await action.run((ctx) => make.makeWorkspace({ kind: SessionWorkspace.name, name: t("privateSession"), input }, ctx));
      if (made.kind === "done") links.open({ kind: "workspace", workspace: made.value.workspace }, { kind: "app", app: CodingApp });
      return made;
    });
  return { run, action };
}

export function NewPrivate() {
  const { t } = useMessages(messages);
  const { run, action } = useNew();
  if (!run) return null;
  return (
    <>
      <Button className={styles.new} hierarchy="tertiary" iconStart={<LockIcon />} onClick={() => void run()} pending={action.pending} title={t("newPrivate")}>
        {t("newPrivate")}
      </Button>
      <ErrorLine text={action.error} />
    </>
  );
}

function Commands() {
  useCommand(New, useNew().run);
  const host = useHost();
  const root = useWorkspace(PI_WORKSPACE, NOTHING);
  const all = root.kind === "ready" && root.held.can.share !== undefined;
  useEffect(() => {
    hostSharingAll = all ? host : undefined;
  }, [all, host]);

  const shown = useShown();
  const action = useAction(shown);
  const info = shown?.data.info;
  const share = info?.kind === SessionWorkspace.name && info.present ? shown?.can.share : undefined;
  const set = (hide: boolean) => share && (() => action.run((ctx: Context) => share.setPrivate({ private: hide }, ctx)));
  useCommand(Hide, info?.present && !info.private ? set(true) : undefined);
  useCommand(Share, info?.present && info.private ? set(false) : undefined);
  return null;
}
