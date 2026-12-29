import { useMe, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { withDistinctNames } from "./account-groups.ts";
import type { AccountSwitchedData } from "./contract.ts";
import { messages } from "./messages.ts";
import { useSubscriptionsData } from "./usage-data.ts";

/** Says in a chat that it went on with another account. Only an owner reads which one: its name can be an email. */
export function SwitchedNote({ entry }: EntryRendererProps<AccountSwitchedData>) {
  const { t } = useMessages(messages);
  const me = useMe();
  const { accounts } = useSubscriptionsData(me?.kind === "person" && me.owner);
  const account = withDistinctNames(accounts).find(({ providerId }) => providerId === entry.data?.provider);
  return (
    <div data-ui="subscriptions">
      <p className="text-center text-xs text-muted-foreground" data-subscriptions-switched="">
        {account ? t("continuedOn", account.accountName) : t("continuedElsewhere")}
      </p>
    </div>
  );
}
