import { Button } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import styles from "./projections.module.css";
import { useHelper } from "./use-ask.ts";

const GUIDE = "https://github.com/githubnext/projections/blob/main/docs/setup/install.md";

type Props = {
  readonly session: SessionId;
  readonly conversation: ConversationKey;
  readonly missing: { readonly old?: string | undefined; readonly canInstall: boolean };
  readonly onInstalled: () => void;
};

export function NoProgram({ session, conversation, missing: { old, canInstall }, onInstalled }: Props) {
  const { t } = useMessages(messages);
  const { helper } = useHelper(session);
  const action = useAction();
  const [isInstalling, setInstalling] = useState(false);
  const [error, setError] = useState<string>();
  const install = async () => {
    if (!helper) return;
    setInstalling(true);
    setError(undefined);
    const result = await action.overlap((ctx) => helper.install({ conversation }, ctx));
    setInstalling(false);
    if (result.kind === "done") onInstalled();
    else setError(result.error);
  };
  return (
    <div className={styles.ask} data-projections-missing="">
      <p>{old === undefined ? t("noProgram") : t("oldProgram", old)}</p>
      {canInstall ? (
        <Button disabled={isInstalling} hierarchy="secondary" onClick={install}>
          {t(isInstalling ? "installing" : "install")}
        </Button>
      ) : (
        <a href={GUIDE} rel="noreferrer" target="_blank">
          {t("howToInstall")}
        </a>
      )}
      {error !== undefined && <ErrorLine text={error} />}
    </div>
  );
}
