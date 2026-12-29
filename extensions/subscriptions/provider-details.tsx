import { Meter } from "@earendil-works/elanor-react";
import type { KindName } from "@earendil-works/pi-roam/v1";
import { BUILT_IN_PROVIDERS, type ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { ProviderMark } from "@earendil-works/pi-roam/v1/web/providers";
import type { ReactNode } from "react";
import type { SubscriptionAccount } from "./contract.ts";
import { accountFacts, allowanceFacts, type LimitView, limitsOf, limitView, percent, planName, timestamp } from "./limits.ts";
import { messages } from "./messages.ts";
import styles from "./styles.module.css";

/**
 * What the accounts of one provider report. One account stands under its own name; several share the provider's, each with
 * a heading of its own.
 */
export function ProviderDetails({
  group,
  now,
  active,
  tools,
}: {
  readonly group: readonly SubscriptionAccount[];
  readonly now: number;
  /** The account of the chat in view. */
  readonly active: ProviderId | undefined;
  /** Buttons at the end of the header. */
  readonly tools: ReactNode;
}) {
  const { t } = useMessages(messages);
  const [first] = group;
  if (!first) return null;
  const alone = group.length === 1;
  const plan = ({ usage }: SubscriptionAccount) => (usage?.plan ? <span className={styles.note}>{planName(usage.plan)}</span> : null);
  return (
    <section className={styles.provider}>
      <header className={styles.heading}>
        <ProviderMark kind={first.thingKind ?? (`pi.providers.${first.provider}` as KindName)} name={first.accountName} />
        <h3>{alone ? first.accountName : BUILT_IN_PROVIDERS.find(({ providerType }) => providerType === first.provider)?.name}</h3>
        {alone ? plan(first) : null}
        {tools}
      </header>
      {group.map((account) => (
        <section aria-label={account.accountName} className={styles.account} data-subscription-account={account.providerId} key={account.providerId}>
          {alone ? null : (
            <div className={styles.heading}>
              <h4 title={account.accountName}>{account.accountName}</h4>
              {plan(account)}
              {account.providerId === active ? (
                <span className={styles.inUse} title={t("inUseAbout")}>
                  {t("inUse")}
                </span>
              ) : null}
            </div>
          )}
          <AccountReport account={account} group={group} now={now} />
        </section>
      ))}
    </section>
  );
}

/** Everything one account reports: its limits, balance and allowances. */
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

const SEMANTIC = { neutral: "neutral", warning: "warning", reached: "negative" } as const;

/** One limit in a line over its bar. A second line comes only with a warning. */
function LimitMeter({ view }: { readonly view: LimitView }) {
  const { t } = useMessages(messages);
  return (
    <Meter.Root className={styles.limit} data-tone={view.tone} semantic={SEMANTIC[view.tone]} value={view.used}>
      <Meter.Label>{view.label}</Meter.Label>
      <span className={styles.note}>{view.resets}</span>
      <Meter.Value className={styles.note}>
        {() => (
          <>
            <strong>{percent(view.used)}</strong> {t("usedShort")}
          </>
        )}
      </Meter.Value>
      <Meter.Track>
        <Meter.Indicator />
      </Meter.Track>
      {view.forecast ? <span className={styles.forecast}>{view.forecast}</span> : null}
    </Meter.Root>
  );
}
