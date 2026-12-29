import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { Fragment, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { withDistinctNames } from "./account-groups.ts";
import { orderAccountsByActive, SessionActiveProviderProbe, selectFeaturedAccount, useDomChatContext } from "./active-chat.tsx";
import { FootGauge } from "./foot-gauge.tsx";
import { FootGaugeSlot } from "./foot-gauge-slot.tsx";
import { limitsOf, limitView } from "./limits.ts";
import type { LimitsActions } from "./limits-popover.tsx";
import { openPreferences } from "./preferences-link.ts";
import { useRailSlots } from "./rail-slot.ts";
import { SidebarLimits } from "./sidebar-limits.tsx";
import { useSubscriptionsData } from "./usage-data.ts";

/** Below 20, where PowerToys docks its meters in the same place. */
const DOCK_ORDER = 10;

/** Draws the lines above each sidebar's foot, or the gauge in it. */
export function Sidebar({ shown, onToggle }: { readonly shown: boolean; readonly onToggle: () => void }) {
  const chat = useDomChatContext();
  const [sessionProvider, setSessionProvider] = useState<ProviderId>();
  const provider = chat.session === undefined ? undefined : sessionProvider;
  const { accounts: read, autoSwitch, loading, now, refresh, refreshProvider } = useSubscriptionsData(true);
  const accounts = withDistinctNames(read);
  // The picker shows the names as they were read.
  const featuredId = selectFeaturedAccount(read, provider, chat.pickerProviderLabel)?.providerId;
  const featured = accounts.find((account) => account.providerId === featuredId);
  const mounts = useRailSlots("subscriptions", DOCK_ORDER);

  const known = provider !== undefined || chat.pickerProviderLabel !== undefined;
  const active = known ? featured?.providerId : undefined;
  const refreshed = useRef<ProviderId>(undefined);
  useEffect(() => {
    if (!known) return;
    if (active !== undefined && active !== refreshed.current) refreshProvider(active);
    refreshed.current = active;
  }, [active, known, refreshProvider]);

  const claude = accounts.filter((account) => account.provider === "anthropic");
  const nearLimit = claude.some((account) => limitsOf(account).shown.some((limit) => limitView(limit, now).tone !== "neutral"));
  const offerSwitch = claude.length > 1 && !autoSwitch && nearLimit ? openPreferences : undefined;
  const actions: LimitsActions = { offerSwitch, loading, refresh, inSidebar: shown, toggleSidebar: onToggle };
  return (
    <>
      {chat.session === undefined ? null : (
        <SessionActiveProviderProbe focusedPaneTitle={chat.focusedPaneTitle} onProvider={setSessionProvider} session={chat.session} />
      )}
      {accounts.length === 0
        ? null
        : mounts.map(({ id, slot, footer, collapsed }) => (
            <Fragment key={id}>
              {shown && !collapsed ? (
                createPortal(
                  <div data-ui="subscriptions">
                    <SidebarLimits accounts={accounts} actions={actions} active={active} now={now} />
                  </div>,
                  slot,
                )
              ) : (
                <FootGaugeSlot footer={footer}>
                  <span data-ui="subscriptions">
                    <FootGauge
                      accounts={orderAccountsByActive(accounts, featured?.providerId)}
                      actions={actions}
                      active={active}
                      collapsed={collapsed}
                      featured={featured}
                      now={now}
                    />
                  </span>
                </FootGaugeSlot>
              )}
            </Fragment>
          ))}
    </>
  );
}
