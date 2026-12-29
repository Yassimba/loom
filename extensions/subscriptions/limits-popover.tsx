import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import type { ReactElement } from "react";
import { byProvider } from "./account-groups.ts";
import { cn } from "./cn.ts";
import type { SubscriptionAccount } from "./contract.ts";
import { messages } from "./messages.ts";
import { Button, Popover } from "./primitives.tsx";
import { ProviderDetails } from "./provider-details.tsx";
import { RefreshButton } from "./refresh-button.tsx";

/** What the popover's buttons do. */
export interface LimitsActions {
  readonly loading: boolean;
  readonly refresh: () => void;
  readonly inSidebar: boolean;
  readonly toggleSidebar: () => void;
  /** Opens the setting that would have helped at the limit now near; `undefined`: nothing to offer. */
  readonly offerSwitch: (() => void) | undefined;
}

export function LimitsPopover({
  accounts,
  now,
  actions,
  active,
  side,
  children,
}: {
  readonly accounts: readonly SubscriptionAccount[];
  readonly now: number;
  readonly actions: LimitsActions;
  /** The account of the chat in view. */
  readonly active: ProviderId | undefined;
  readonly side: "top" | "right";
  readonly children: ReactElement;
}) {
  const { t } = useMessages(messages);
  const { open, onOpenChange: setOpen } = usePopup();
  const leaving = (act: () => void) => () => {
    setOpen(false);
    act();
  };
  const offerSwitch = accounts.some(({ provider }) => provider === "anthropic") ? actions.offerSwitch : undefined;
  const tools = <RefreshButton loading={actions.loading} onRefresh={actions.refresh} />;
  return (
    <Popover.Root onOpenChange={setOpen} open={open}>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <Popover.Content
        data-ui="subscriptions"
        align={side === "top" ? "center" : "end"}
        aria-label={t("title")}
        className="max-h-(--available-height) w-76 gap-0 p-0 font-sans text-sm"
        collisionPadding={8}
        data-subscriptions-popover=""
        side={side}
      >
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-3">
          {byProvider(accounts).map((group, at) => (
            <div className={cn(at > 0 && "border-t pt-3")} key={group[0]?.provider}>
              <ProviderDetails active={active} group={group} now={now} tools={at === 0 ? tools : undefined} />
            </div>
          ))}
        </div>
        {offerSwitch || !actions.inSidebar ? (
          <div className="flex shrink-0 flex-col items-start border-t p-1.5">
            {offerSwitch ? (
              <Button className="text-xs text-muted-foreground" data-subscriptions-offer-switch="" onClick={leaving(offerSwitch)} size="small" variant="ghost">
                {t("autoSwitchOffer")}
              </Button>
            ) : null}
            {actions.inSidebar ? null : (
              <Button
                className="text-xs text-muted-foreground"
                data-subscriptions-pop-toggle=""
                onClick={leaving(actions.toggleSidebar)}
                size="small"
                variant="ghost"
              >
                {t("showSidebarPane")}
              </Button>
            )}
          </div>
        ) : null}
      </Popover.Content>
    </Popover.Root>
  );
}
