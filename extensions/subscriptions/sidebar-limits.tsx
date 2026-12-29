import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { byProvider, leadOf } from "./account-groups.ts";
import { cn } from "./cn.ts";
import type { SubscriptionAccount } from "./contract.ts";
import { TONES } from "./limit-meter.tsx";
import { fullest, limitsOf, limitView, percent } from "./limits.ts";
import { type LimitsActions, LimitsPopover } from "./limits-popover.tsx";
import { messages } from "./messages.ts";
import { Button, Tooltip } from "./primitives.tsx";
import { ProviderDetails } from "./provider-details.tsx";
import { RingedMark } from "./ringed-mark.tsx";

/** A row with a mark for each provider above the sidebar's foot, with a number on those that warn. Hover shows its accounts' limits, a press everything on them. */
export function SidebarLimits({
  accounts,
  now,
  actions,
  active,
}: {
  readonly accounts: readonly SubscriptionAccount[];
  readonly now: number;
  readonly actions: LimitsActions;
  readonly active: ProviderId | undefined;
}) {
  const { t } = useMessages(messages);
  return (
    <section aria-label={t("title")} className="flex max-h-44 flex-wrap gap-1 overflow-y-auto px-4 pb-2 font-sans" data-subscriptions-rail="">
      <Tooltip.Group delay={200} hoverable={false}>
        {byProvider(accounts).map((group) => {
          const account = leadOf(group, active);
          if (!account) return null;
          const [limit] = fullest(limitsOf(account).shown, 1);
          const view = limit && limitView(limit, now);
          const warns = view !== undefined && view.tone !== "neutral";
          return (
            <Tooltip.Root key={account.provider}>
              <LimitsPopover accounts={group} actions={actions} active={active} now={now} side="top">
                <Tooltip.Trigger asChild>
                  <Button
                    aria-label={view ? t("used", account.accountName, percent(view.used)) : account.accountName}
                    className="h-9 min-w-9 gap-1 px-1 text-sidebar-foreground"
                    data-subscription-row={group[0]?.providerId}
                    iconOnly
                    variant="ghost"
                  >
                    <RingedMark account={account} limit={view} size={26} />
                    {warns ? <span className={cn("text-xs font-medium tabular-nums", TONES[view.tone])}>{percent(view.used)}</span> : null}
                  </Button>
                </Tooltip.Trigger>
              </LimitsPopover>
              <Tooltip.Content
                data-ui="subscriptions"
                className="w-76 flex-col items-stretch gap-3 rounded-lg bg-popover p-3 font-sans text-sm text-popover-foreground shadow-float"
                collisionPadding={8}
                data-subscriptions-tooltip=""
                side="top"
                sideOffset={4}
              >
                <ProviderDetails active={active} brief group={group} now={now} />
              </Tooltip.Content>
            </Tooltip.Root>
          );
        })}
      </Tooltip.Group>
    </section>
  );
}
