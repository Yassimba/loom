import { useHeld, useMe, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { withDistinctNames } from "./account-groups.ts";
import { type AccountSwitchedData, Subscriptions } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./styles.module.css";

const READ = ["accounts"] as const;

/** Says in a chat that it went on with another account. Only an owner reads which one: its name can be an email. */
export function SwitchedNote({ entry }: EntryRendererProps<AccountSwitchedData>) {
  const { t } = useMessages(messages);
  const me = useMe();
  const hold = useHeld(Subscriptions, me?.kind === "person" && me.owner ? {} : undefined, READ);
  const accounts = hold.kind === "ready" ? withDistinctNames(hold.held.data.accounts) : [];
  const account = accounts.find(({ providerId }) => providerId === entry.data?.provider);
  return (
    <p className={styles.switched} data-subscriptions-switched="">
      {account ? t("continuedOn", account.accountName) : t("continuedElsewhere")}
    </p>
  );
}
