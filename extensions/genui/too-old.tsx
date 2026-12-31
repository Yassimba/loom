import { Button } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";

/** An open page only runs scripts that Pi allowed when it opened. */
export function TooOld() {
  const { t } = useMessages(messages);
  return (
    <>
      <p>{t("tooOld")}</p>
      <Button onClick={() => location.reload()}>{t("reload")}</Button>
    </>
  );
}
