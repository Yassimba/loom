import { AccountMark } from "./account-mark.tsx";
import { cn } from "./cn.ts";
import type { SubscriptionAccount } from "./contract.ts";
import { TONES } from "./limit-meter.tsx";
import type { LimitView } from "./limits.ts";
import { tintOf } from "./tint.ts";

/**
 * An account's logo on a disc of its colour, whose edge fills clockwise with `limit`. Without one, the logo alone. All of
 * it has one colour: the logo's, or the limit's warning.
 */
export function RingedMark({ account, limit, size }: { readonly account: SubscriptionAccount; readonly limit: LimitView | undefined; readonly size: number }) {
  const warns = limit !== undefined && limit.tone !== "neutral";
  return (
    <span
      className={cn("relative isolate grid shrink-0 place-items-center", warns && TONES[limit.tone], account.stale && "opacity-60")}
      style={{ width: size, height: size, color: warns ? undefined : tintOf(account) }}
    >
      {limit ? <Disc used={limit.used} /> : null}
      <AccountMark account={account} oneColor size={Math.round(size * 0.46)} />
    </span>
  );
}

function Disc({ used }: { readonly used: number }) {
  return (
    <svg aria-hidden="true" className="absolute inset-0 -z-10 size-full -rotate-90" data-subscriptions-ring="" fill="none" viewBox="0 0 26 26">
      <circle cx="13" cy="13" fill="currentColor" fillOpacity="0.18" r="13" />
      {used > 0 ? (
        <circle
          cx="13"
          cy="13"
          pathLength="100"
          r="12.125"
          stroke="currentColor"
          strokeDasharray={used < 100 ? `${used} 100` : undefined}
          strokeLinecap="round"
          strokeWidth="1.75"
        />
      ) : null}
    </svg>
  );
}
