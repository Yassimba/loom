import { Meter } from "@earendil-works/elanor-react";
import { BUILT_IN_PROVIDERS, type ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { SubscriptionAccount } from "./contract.ts";
import { accountFacts, allowanceFacts, type LimitView, limitsOf, limitView, percent, planName, timestamp } from "./limits.ts";
import { Mark } from "./mark.tsx";
import { messages } from "./messages.ts";
import styles from "./styles.module.css";

export function ProviderDetails({
  group,
  now,
  active,
}: {
  readonly group: readonly SubscriptionAccount[];
  readonly now: number;
  readonly active: ProviderId | undefined;
}) {
  const { t } = useMessages(messages);
  const [first] = group;
  if (!first) return null;
  const alone = group.length === 1;
  const plan = ({ usage }: SubscriptionAccount) => (usage?.plan ? <span className={styles.badge}>{planName(usage.plan)}</span> : null);
  return (
    <section className={styles.provider}>
      <header className={styles.heading}>
        <Mark account={first} size={16} />
        <h3>{alone ? first.accountName : BUILT_IN_PROVIDERS.find(({ providerType }) => providerType === first.provider)?.name}</h3>
        {alone && first.email && first.email !== first.accountName ? <span className={styles.email}>{first.email}</span> : null}
        {alone ? plan(first) : null}
      </header>
      {group.map((account) => (
        <section aria-label={account.accountName} className={styles.account} data-subscription-account={account.providerId} key={account.providerId}>
          {alone ? null : (
            <div className={styles.heading}>
              <h4 title={account.accountName}>{account.accountName}</h4>
              {account.providerId === active ? (
                <span className={styles.badge} title={t("inUseAbout")}>
                  {t("inUse")}
                </span>
              ) : null}
              {plan(account)}
            </div>
          )}
          <AccountReport account={account} group={group} now={now} />
        </section>
      ))}
    </section>
  );
}

function AccountReport({
  account,
  group,
  now,
}: {
  readonly account: SubscriptionAccount;
  readonly group: readonly SubscriptionAccount[];
  readonly now: number;
}) {
  const { t } = useMessages(messages);
  const { usage, error, stale } = account;
  const { shown, unused } = limitsOf(account, group);
  const facts = [...accountFacts(account), ...allowanceFacts(account)];
  return (
    <>
      {error ? <ErrorLine text={error} /> : null}
      {error && stale && usage ? <p className={styles.note}>{t("lastChecked", timestamp(usage.checkedAt))}</p> : null}
      {shown.map((limit) => (
        <LimitMeter key={`${limit.limitName}:${limit.durationSeconds}`} view={limitView(limit, now, usage?.windows)} />
      ))}
      {unused.length > 0 ? <p className={styles.note}>{t("unusedLimits", [...new Set(unused.map(({ limitName }) => limitName))].join(", "))}</p> : null}
      {facts.length > 0 ? (
        <dl className={styles.facts}>
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {account.provider === "openai" && !error ? (
        <a href="https://chatgpt.com/settings/usage" rel="noopener noreferrer" target="_blank">
          {t("viewChatGPTUsage")}
        </a>
      ) : usage && shown.length === 0 && facts.length === 0 ? (
        <p className={styles.note}>{t("noMetered")}</p>
      ) : null}
    </>
  );
}

function LimitMeter({ view }: { readonly view: LimitView }) {
  const { t } = useMessages(messages);
  return (
    <Meter.Root className={styles.limit} data-tone={view.tone} value={view.used}>
      <Meter.Label>{view.label}</Meter.Label>
      <Meter.Track>
        <Meter.Indicator />
      </Meter.Track>
      <Meter.Value>{() => percent(view.used)}</Meter.Value>
      <span title={view.resets && t("resetsIn", view.resets)}>{view.resets && `↺ ${view.resets}`}</span>
      {view.forecast ? <span className={styles.forecast}>{view.forecast}</span> : null}
    </Meter.Root>
  );
}
