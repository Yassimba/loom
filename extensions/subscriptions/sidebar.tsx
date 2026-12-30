import { sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import { createPortal, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useEffectEvent, useState } from "react";
import { byProvider, groupKey, withDistinctNames } from "./account-groups.ts";
import { Subscriptions } from "./contract.ts";
import { limitsOf, limitView } from "./limits.ts";
import { messages } from "./messages.ts";
import { ProviderButton, type Refresh } from "./provider-button.tsx";
import { useRailSlots } from "./rail-slot.ts";
import styles from "./styles.module.css";

const POLL_MS = 60_000;
const READ = ["accounts", "autoSwitch"] as const;
const MODEL = ["model"] as const;

/** A mark for each provider above the sidebar's foot, or one for all where the sidebar is folded or the marks are hidden. */
export function Sidebar({ shown, onToggle }: { readonly shown: boolean; readonly onToggle: () => void }) {
  const route = useRoute();
  const target = route.kind === "target" || route.kind === "at" ? route.target : undefined;
  const props = { shown, onToggle };
  return target?.kind === "workspace" ? <OfChat {...props} workspace={target.workspace} /> : <Marks {...props} active={undefined} />;
}

type MarksProps = Parameters<typeof Sidebar>[0] & { readonly active: ProviderId | undefined };

/** The marks beside a chat, which know the account it uses. */
function OfChat({ workspace, ...props }: Parameters<typeof Sidebar>[0] & { readonly workspace: WorkspaceId }) {
  const session = sessionOf(workspace);
  const main = useMainConversation(session);
  const choice = useHeld(ConversationChoice, main.kind === "ready" ? { session, conversation: main.main } : undefined, MODEL);
  return <Marks {...props} active={choice.kind === "ready" ? choice.held.data.model?.provider : undefined} />;
}

function Marks({ shown, onToggle, active }: MarksProps) {
  const { t } = useMessages(messages);
  const hold = useHeld(Subscriptions, {}, READ);
  const refresh = hold.kind === "ready" ? hold.held.plain.refresh : undefined;
  const now = usePolling(refresh);
  const slots = useRailSlots();
  if (hold.kind !== "ready") return null;
  const accounts = withDistinctNames(hold.held.data.accounts);
  if (accounts.length === 0) return null;
  const groups = byProvider(accounts);
  const claude = accounts.filter(({ provider }) => provider === "anthropic");
  const nearLimit = claude.some((account) => limitsOf(account).shown.some((limit) => limitView(limit, now).tone !== "neutral"));
  const shared = { active, now, refresh, offerSwitch: claude.length > 1 && !hold.held.data.autoSwitch && nearLimit };
  return slots.map(({ slot, collapsed }, at) =>
    createPortal(
      <section aria-label={t("title")} className={styles.marks} data-collapsed={collapsed || undefined} data-subscriptions-rail="">
        {shown && !collapsed ? (
          groups.map((group) => <ProviderButton {...shared} groups={[group]} key={group[0] && groupKey(group[0])} />)
        ) : (
          <ProviderButton {...shared} groups={groups} onShow={shown ? undefined : onToggle} side={collapsed ? "inline-end" : "top"} />
        )}
      </section>,
      slot,
      `${at}`,
    ),
  );
}

/** Reads the accounts now and every minute while the page is in view; the time of the last read. */
function usePolling(refresh: Refresh | undefined): number {
  const [now, setNow] = useState(Date.now);
  const { overlap } = useAction();
  const read = useEffectEvent(() => {
    if (!refresh || document.visibilityState === "hidden") return;
    setNow(Date.now());
    void overlap((ctx) => refresh({ manual: false }, ctx));
  });
  const ready = refresh !== undefined;
  useEffect(() => {
    if (!ready) return;
    const again = () => read();
    again();
    const timer = setInterval(again, POLL_MS);
    document.addEventListener("visibilitychange", again);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
    };
  }, [ready]);
  return now;
}
