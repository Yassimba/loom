import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { cn } from "./cn.ts";
import type { SubscriptionAccount, UsageWindow } from "./contract.ts";
import { limitsOf, limitView, percent, type Tone } from "./limits.ts";
import { messages } from "./messages.ts";
import { Progress } from "./primitives.tsx";
import { tintOf } from "./tint.ts";

export const TONES: Record<Tone, string> = {
  neutral: "text-muted-foreground",
  warning: "text-warning",
  reached: "text-destructive",
};

/** One limit in a line over its bar. A second line comes only with a warning. */
function LimitMeter({
  limit,
  siblings,
  now,
  tint,
}: {
  readonly limit: UsageWindow;
  readonly siblings: readonly UsageWindow[];
  readonly now: number;
  readonly tint: string;
}) {
  const { t } = useMessages(messages);
  const view = limitView(limit, now, siblings);
  const calm = view.tone === "neutral";
  return (
    <div className="flex flex-col gap-1.5" data-subscription-window={limit.limitName}>
      <div className="flex items-baseline gap-2">
        <span className="min-w-0 flex-1 truncate">{view.label}</span>
        <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums">{view.resets}</span>
        <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
          <span className={cn("text-sm font-medium", calm ? "text-foreground" : TONES[view.tone])}>{percent(view.used)}</span> {t("usedShort")}
        </span>
      </div>
      <Progress
        aria-label={view.label}
        className={cn("bg-current/18 *:bg-current", TONES[view.tone])}
        style={calm ? { color: tint } : undefined}
        value={view.used}
      />
      {view.forecast ? <span className={cn("text-xs tabular-nums", TONES[view.tone])}>{view.forecast}</span> : null}
    </div>
  );
}

/** An account's limits, the same ones for each of its `group`. */
export function LimitMeters({
  account,
  group,
  now,
}: {
  readonly account: SubscriptionAccount;
  readonly group: readonly SubscriptionAccount[];
  readonly now: number;
}) {
  return limitsOf(account, group).shown.map((limit) => (
    <LimitMeter
      key={`${limit.limitName}:${limit.kind}:${limit.durationSeconds}`}
      limit={limit}
      now={now}
      siblings={account.usage?.windows ?? []}
      tint={tintOf(account)}
    />
  ));
}
