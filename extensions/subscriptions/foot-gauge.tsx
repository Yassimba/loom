import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { byProvider } from "./account-groups.ts";
import type { SubscriptionAccount } from "./contract.ts";
import { SubscriptionsIcon } from "./icon.tsx";
import { limitsOf, limitView, money, percent } from "./limits.ts";
import { type LimitsActions, LimitsPopover } from "./limits-popover.tsx";
import { messages } from "./messages.ts";
import { Button } from "./primitives.tsx";
import { RingedMark } from "./ringed-mark.tsx";

const MOST_PROVIDERS = 3;

/** The sidebar's lines in one small ring, for when it is folded or the lines are hidden. */
export function FootGauge({
  accounts,
  featured,
  collapsed,
  now,
  actions,
  active,
}: {
  readonly accounts: readonly SubscriptionAccount[];
  readonly featured: SubscriptionAccount | undefined;
  readonly collapsed: boolean;
  readonly now: number;
  readonly actions: LimitsActions;
  readonly active: ProviderId | undefined;
}) {
  const { t } = useMessages(messages);
  const first = featured && limitsOf(featured).shown[0];
  const view = first && limitView(first, now);
  const balance = featured?.usage?.balance;
  const said = !featured
    ? t("title")
    : view
      ? `${featured.accountName}, ${percent(view.used)} used. ${view.resets}`
      : balance
        ? `${featured.accountName}, ${money(balance.currency, balance.available)} left`
        : featured.accountName;
  return (
    <LimitsPopover
      accounts={byProvider(accounts).slice(0, MOST_PROVIDERS).flat()}
      actions={actions}
      active={active}
      now={now}
      side={collapsed ? "right" : "top"}
    >
      <Button
        aria-label={said}
        className="text-sidebar-foreground"
        data-subscriptions-foot-gauge={featured?.providerId ?? ""}
        iconOnly
        size="small"
        title={said}
        variant="ghost"
      >
        {featured ? <RingedMark account={featured} limit={view} size={24} /> : <SubscriptionsIcon />}
      </Button>
    </LimitsPopover>
  );
}
