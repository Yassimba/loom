import { Button, IconButton } from "@earendil-works/elanor-react";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { type Held, Popover, type Popup, RefreshIcon, useAction, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { MeModalRoute } from "@earendil-works/pi-roam/v1/web/chrome";
import { openModalRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { useCallback, useRef } from "react";
import { groupKey, leadOf } from "./account-groups.ts";
import type { SubscriptionAccount, Subscriptions } from "./contract.ts";
import { fullest, limitsOf, limitView, percent } from "./limits.ts";
import { Mark } from "./mark.tsx";
import { messages } from "./messages.ts";
import { ProviderDetails } from "./provider-details.tsx";
import styles from "./styles.module.css";

export type Refresh = Held<typeof Subscriptions>["plain"]["refresh"];

export const openPreferences = () => openModalRoute(MeModalRoute, ["preferences"]);

function useStayingPopup(): Popup {
  const popup = usePopup();
  const { onOpenChange } = popup;
  const change = useCallback<Popup["onOpenChange"]>(
    (open, details) => {
      if (!open && details && "reason" in details && details.reason === "trigger-press") return;
      onOpenChange(open, details);
    },
    [onOpenChange],
  );
  return { ...popup, onOpenChange: change };
}

export function ProviderButton({
  groups,
  active,
  now,
  refresh,
  offerSwitch,
  onShow,
  side = "top",
}: {
  readonly groups: readonly (readonly SubscriptionAccount[])[];
  readonly active: ProviderId | undefined;
  readonly now: number;
  readonly refresh: Refresh | undefined;
  readonly offerSwitch: boolean;
  readonly onShow?: (() => void) | undefined;
  readonly side?: "top" | "inline-end";
}) {
  const { t } = useMessages(messages);
  const popup = useStayingPopup();
  const trigger = useRef<HTMLButtonElement>(null);
  const action = useAction();
  const lead = leadOf(groups.flat(), active);
  if (!lead) return null;
  const limit = fullest(limitsOf(lead).shown);
  const view = limit && limitView(limit, now);
  const leaving = (act: () => void) => () => {
    popup.onOpenChange(false);
    act();
  };
  return (
    <Popover.Root popup={popup}>
      <Popover.Trigger
        aria-label={view ? t("used", lead.accountName, percent(view.used)) : lead.accountName}
        className={styles.mark}
        closeDelay={80}
        data-stale={lead.stale || undefined}
        data-subscription-row={groups[0]?.[0]?.providerId}
        data-tone={view?.tone}
        delay={0}
        openOnHover
        ref={trigger}
      >
        {view ? (
          <svg aria-hidden="true" className={styles.ring} data-subscriptions-ring="" fill="none" viewBox="0 0 28 28">
            <circle cx="14" cy="14" r="12.75" />
            {view.used > 0 ? <circle cx="14" cy="14" pathLength="100" r="12.75" strokeDasharray={`${view.used} 100`} /> : null}
          </svg>
        ) : null}
        <Mark account={lead} size={14} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align={side === "top" ? "start" : "end"} anchor={() => trigger.current?.parentElement ?? null} side={side} sideOffset={4}>
          <Popover.Popup aria-label={t("title")} className={styles.popup} data-subscriptions-popover="">
            {groups.map((group) => (
              <ProviderDetails active={active} group={group} key={group[0] && groupKey(group[0])} now={now} />
            ))}
            <footer className={styles.foot}>
              {lead.usage ? (
                <>
                  {t("updated")} <TimeAgo at={Date.parse(lead.usage.checkedAt) as EpochMs} />
                </>
              ) : null}
              <IconButton
                aria-label={t("refreshLabel")}
                data-subscriptions-refresh=""
                density="compact"
                disabled={!refresh || action.pending}
                focusableWhenDisabled
                hierarchy="tertiary"
                onClick={() => void action.run(async (ctx) => refresh?.({ manual: true }, ctx))}
              >
                <RefreshIcon />
              </IconButton>
            </footer>
            {offerSwitch && groups.some(([first]) => first?.provider === "anthropic") ? (
              <Button className={styles.action} data-subscriptions-offer-switch="" density="compact" hierarchy="tertiary" onClick={leaving(openPreferences)}>
                {t("autoSwitchOffer")}
              </Button>
            ) : null}
            {onShow ? (
              <Button className={styles.action} data-subscriptions-pop-toggle="" density="compact" hierarchy="tertiary" onClick={leaving(onShow)}>
                {t("showSidebarPane")}
              </Button>
            ) : null}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
