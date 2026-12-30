import { Button, IconButton } from "@earendil-works/elanor-react";
import type { KindName } from "@earendil-works/pi-roam/v1";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { type Held, Popover, type Popup, RefreshIcon, useAction, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { MeModalRoute } from "@earendil-works/pi-roam/v1/web/chrome";
import { openModalRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { ProviderMark } from "@earendil-works/pi-roam/v1/web/providers";
import { useCallback, useRef } from "react";
import { groupKey, leadOf } from "./account-groups.ts";
import type { SubscriptionAccount, Subscriptions } from "./contract.ts";
import { fullest, limitsOf, limitView, percent } from "./limits.ts";
import { messages } from "./messages.ts";
import { ProviderDetails } from "./provider-details.tsx";
import styles from "./styles.module.css";

export type Refresh = Held<typeof Subscriptions>["plain"]["refresh"];

export const openPreferences = () => openModalRoute(MeModalRoute, ["preferences"]);

/** `usePopup`, but a press on a trigger that already opened on hover keeps it open. */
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

/** A provider's logo in a circle that fills with its fullest limit. Hover or a press shows the limits. */
export function ProviderButton({
  groups,
  active,
  now,
  refresh,
  offerSwitch,
  onShow,
  side = "top",
}: {
  /** The accounts it stands for, by provider. */
  readonly groups: readonly (readonly SubscriptionAccount[])[];
  /** The account of the chat in view. */
  readonly active: ProviderId | undefined;
  readonly now: number;
  readonly refresh: Refresh | undefined;
  /** Whether the setting that switches accounts would help now. */
  readonly offerSwitch: boolean;
  /** Shows the hidden marks again. */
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
        data-stale={lead.stale || undefined}
        data-subscription-row={groups[0]?.[0]?.providerId}
        data-tone={view?.tone}
        delay={200}
        openOnHover
        ref={trigger}
      >
        <span className={styles.ring}>
          {view ? (
            <svg aria-hidden="true" data-subscriptions-ring="" fill="none" viewBox="0 0 26 26">
              <circle className={styles.disc} cx="13" cy="13" r="13" />
              <circle cx="13" cy="13" pathLength="100" r="12" stroke="currentColor" strokeDasharray={`${view.used} 100`} strokeWidth="2" />
            </svg>
          ) : null}
          <ProviderMark kind={lead.thingKind ?? (`pi.providers.${lead.provider}` as KindName)} name={lead.accountName} size="12px" />
        </span>
        {view && view.tone !== "neutral" && side === "top" ? percent(view.used) : null}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          align={side === "top" ? "start" : "end"}
          // Above the row and not its own mark, so that it stays over the sidebar.
          anchor={() => trigger.current?.parentElement ?? null}
          side={side}
          sideOffset={4}
        >
          <Popover.Popup aria-label={t("title")} className={styles.popup} data-subscriptions-popover="">
            {groups.map((group, at) => (
              <ProviderDetails
                active={active}
                group={group}
                key={group[0] && groupKey(group[0])}
                now={now}
                tools={
                  at === 0 ? (
                    <IconButton
                      aria-label={t("refreshLabel")}
                      data-subscriptions-refresh=""
                      disabled={!refresh || action.pending}
                      focusableWhenDisabled
                      onClick={() => void action.run(async (ctx) => refresh?.({ manual: true }, ctx))}
                    >
                      <RefreshIcon />
                    </IconButton>
                  ) : undefined
                }
              />
            ))}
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
