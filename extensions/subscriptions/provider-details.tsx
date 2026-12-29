import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import { PROVIDER_NAMES } from "./account-groups.ts";
import { AccountMark } from "./account-mark.tsx";
import { cn } from "./cn.ts";
import type { SubscriptionAccount } from "./contract.ts";
import { Facts } from "./facts.tsx";
import { LimitMeters } from "./limit-meter.tsx";
import { accountFacts, allowanceFacts, limitsOf, planName, timestamp } from "./limits.ts";
import { messages } from "./messages.ts";
import { Button } from "./primitives.tsx";

/**
 * What the accounts of one provider report. One account stands under its own name; several share the provider's, each with
 * a heading of its own.
 */
export function ProviderDetails({
  group,
  now,
  active,
  brief = false,
  tools,
}: {
  readonly group: readonly SubscriptionAccount[];
  readonly now: number;
  /** The account of the chat in view. */
  readonly active: ProviderId | undefined;
  /** The limits alone, for a look on hover. */
  readonly brief?: boolean;
  /** Buttons at the end of the header. */
  readonly tools?: ReactNode;
}) {
  const { t } = useMessages(messages);
  const [first] = group;
  if (!first) return null;
  const alone = group.length === 1;
  const Report = brief ? AccountSummary : AccountReport;
  const planOf = ({ usage }: SubscriptionAccount) => (usage?.plan ? planName(usage.plan) : undefined);
  return (
    <section className="flex flex-col gap-3">
      <header className="flex h-7 items-center gap-2">
        <AccountMark account={first} />
        <h3 className="min-w-0 flex-1 truncate text-sm font-medium">{alone ? first.accountName : PROVIDER_NAMES[first.provider]}</h3>
        {alone ? <Note text={planOf(first)} /> : null}
        {tools ? <span className="-me-1.5 flex shrink-0">{tools}</span> : null}
      </header>
      <div className="flex flex-col gap-4">
        {group.map((account, at) => (
          <section
            aria-label={account.accountName}
            className={cn("flex flex-col gap-3", at > 0 && "border-t pt-3")}
            data-subscription-account={account.providerId}
            key={account.providerId}
          >
            {alone ? null : (
              <div className="flex items-baseline gap-2">
                <h4 className="min-w-0 flex-1 truncate text-sm font-medium" title={account.accountName}>
                  {account.accountName}
                </h4>
                <Note text={planOf(account)} />
                {account.providerId === active ? (
                  <span className="shrink-0 text-xs font-medium text-info" title={t("inUseAbout")}>
                    {t("inUse")}
                  </span>
                ) : null}
              </div>
            )}
            <Report account={account} group={group} now={now} />
          </section>
        ))}
      </div>
    </section>
  );
}

const Note = ({ text }: { readonly text: string | undefined }) => (text ? <span className="shrink-0 text-xs text-muted-foreground">{text}</span> : null);

interface ReportProps {
  readonly account: SubscriptionAccount;
  readonly group: readonly SubscriptionAccount[];
  readonly now: number;
}

function AccountSummary({ account, group, now }: ReportProps) {
  const { t } = useMessages(messages);
  if (limitsOf(account, group).shown.length > 0) return <LimitMeters account={account} group={group} now={now} />;
  return account.error ? <span className="text-xs text-muted-foreground">{t("unavailable")}</span> : <Facts facts={accountFacts(account).slice(0, 1)} />;
}

/** Everything one account reports: its limits, balance and allowances. */
function AccountReport({ account, group, now }: ReportProps) {
  const { t } = useMessages(messages);
  const { usage, error, stale } = account;
  const { shown, unused } = limitsOf(account, group);
  const facts = [...accountFacts(account), ...allowanceFacts(account)];
  const empty = usage && shown.length === 0 && facts.length === 0;
  return (
    <>
      {error ? (
        <div className="flex flex-col gap-1 text-xs" role="alert">
          <p className="text-destructive">{error}</p>
          {stale && usage ? <p className="text-muted-foreground">{t("lastChecked", timestamp(usage.checkedAt))}</p> : null}
        </div>
      ) : null}
      <LimitMeters account={account} group={group} now={now} />
      {unused.length > 0 ? (
        <p className="text-xs text-muted-foreground">{t("unusedLimits", [...new Set(unused.map(({ limitName }) => limitName))].join(", "))}</p>
      ) : null}
      <Facts facts={facts} />
      {account.provider === "openai" && !error ? (
        <Button asChild className="self-start" size="small" variant="outline">
          <a href="https://chatgpt.com/settings/usage" rel="noopener noreferrer" target="_blank">
            {t("viewChatGPTUsage")}
          </a>
        </Button>
      ) : empty ? (
        <p className="text-muted-foreground">{t("noMetered")}</p>
      ) : null}
    </>
  );
}
