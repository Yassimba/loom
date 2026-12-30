import { ErrorLine, SwitchRow, useAction, useHeld, useMe, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type PreferenceControlProps, usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { withDistinctNames } from "./account-groups.ts";
import { neverCostsExtra } from "./claude-switch.ts";
import { RailPanelPreference, Subscriptions } from "./contract.ts";
import { messages } from "./messages.ts";

const READ = ["accounts", "autoSwitch"] as const;

/** The plugin's rows in Your preferences: the sidebar's, and for an owner with several Claude accounts, the switch's. */
export function SubscriptionsRows({ label, description }: PreferenceControlProps) {
  const [shown, setShown] = usePreference(RailPanelPreference);
  const action = useAction();
  const me = useMe();
  return (
    <>
      <SwitchRow
        checked={shown}
        data={{ "data-subscriptions-rail-checkbox": "" }}
        description={description}
        disabled={action.pending}
        label={label}
        onChange={(next) => void action.run((ctx) => setShown(next, ctx))}
      />
      <Failure text={action.error} />
      {me?.kind === "person" && me.owner ? <AutoSwitchRow /> : null}
    </>
  );
}

function AutoSwitchRow() {
  const { t } = useMessages(messages);
  const hold = useHeld(Subscriptions, {}, READ);
  const action = useAction();
  if (hold.kind !== "ready") return null;
  const { accounts, autoSwitch } = hold.held.data;
  const { setAutoSwitch } = hold.held.plain;
  const claude = withDistinctNames(accounts).filter(({ provider }) => provider === "anthropic");
  if (claude.length < 2 && !autoSwitch) return null;
  const skipped = claude.filter((account) => !neverCostsExtra(account)).map(({ accountName }) => accountName);
  return (
    <>
      <SwitchRow
        checked={autoSwitch}
        data={{ "data-subscriptions-auto-switch": "" }}
        description={skipped.length > 0 ? `${t("autoSwitchAbout")} ${t("autoSwitchSkips", skipped.join(", "))}` : t("autoSwitchAbout")}
        disabled={action.pending}
        label={t("autoSwitchLabel")}
        onChange={(on) => void action.run((ctx) => setAutoSwitch({ on }, ctx))}
      />
      <Failure text={action.error} />
    </>
  );
}

const Failure = ({ text }: { readonly text: string | undefined }) =>
  text === undefined ? null : (
    <li>
      <ErrorLine text={text} />
    </li>
  );
