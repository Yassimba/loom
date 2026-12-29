import { Button } from "@earendil-works/elanor-react";
import { type Context, defineFacet, mayMake, PI_WORKSPACE, Translations, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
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
import { CodingRailActions, CodingRailSections, type RailAction } from "@earendil-works/pi-roam/v1/web/coding";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useEffect } from "react";
import { messages } from "./messages.ts";
import { privateSessions } from "./plugin.ts";
import styles from "./private-sessions.module.css";

const New: Command = { id: privateSessions.id("new"), title: messages.message("new"), icon: LockIcon };
const Hide: Command = { id: privateSessions.id("hide"), title: messages.message("hideCommand"), searchTerms: [messages.message("hidden")], icon: LockIcon };
const Share: Command = { id: privateSessions.id("share"), title: messages.message("shareCommand"), icon: GroupIcon };

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  for (const each of [New, Hide, Share]) command(self, each);
  pageHold(self, Commands);
  self.contribute(CodingRailSections, [{ slot: "header", part: privateSessions.id("new"), order: 10, component: NewButton }]);
  self.contribute(CodingRailActions, [rowAction(true), rowAction(false)]);
});

/** The page, while the reader may share every place: a row's menu can't tell what they may do with that row alone. */
let sharer: ReturnType<typeof useHost> | undefined;

/**
 * Makes a session private, or shares it again, from its menu in the sidebar. Threads and Pinned don't know whether a
 * session is private, so both are offered there: each does nothing where it is so already.
 */
function rowAction(hide: boolean): RailAction {
  return {
    id: privateSessions.id(hide ? "hide-row" : "share-row"),
    title: messages.message(hide ? "hide" : "share"),
    order: 61,
    icon: hide ? LockIcon : GroupIcon,
    appliesTo: (row) =>
      sharer !== undefined &&
      row.kind === "workspace" &&
      row.workspaceKind === SessionWorkspace.name &&
      row.presence.kind === "present" &&
      row.access?.private !== hide,
    run: async (row, context) =>
      sharer?.root(async (ctx) => {
        const place = withTicks(await ctx.get(Workspace, { workspace: row.workspace }), "share");
        if (!place) throw Error("You need the Admin role in this session to change who sees it.");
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

/** Makes a private session in the project shown, and opens it. */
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
      const made = await action.run((ctx) => make.makeWorkspace({ kind: SessionWorkspace.name, name: t("unnamed"), input }, ctx));
      if (made.kind === "done") links.open({ kind: "workspace", workspace: made.value.workspace }, { kind: "app", app: CodingApp });
      return made;
    });
  return { run, action };
}

function NewButton() {
  const { t } = useMessages(messages);
  const { run, action } = useNew();
  if (!run) return null;
  return (
    <>
      <Button className={styles.new} hierarchy="tertiary" iconStart={<LockIcon />} onClick={() => void run()} pending={action.pending} title={t("new")}>
        {t("new")}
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
    sharer = all ? host : undefined;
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
