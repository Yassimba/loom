import { ButtonLink, Stack } from "@earendil-works/elanor-react";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { ChatBubbleIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { preferenceSection } from "@earendil-works/pi-roam/v1/web/preferences";
import { messages } from "./messages.ts";
import { signInAt } from "./sign-in.ts";

export default defineFacet((_host, self) => {
  // Outside Radius's frame, Pager's own switch works.
  if (window.parent === window || !location.hostname.endsWith(".rdtun.com")) return;
  preferenceSection(self, { name: "radius-notifications", title: messages.message("title"), icon: ChatBubbleIcon, component: OwnTab });
});

function OwnTab() {
  const { t } = useMessages(messages);
  return (
    <Stack align="start" gap="medium">
      <p>{t("why")}</p>
      <p>{t("iphone")}</p>
      <ButtonLink hierarchy="primary" href={signInAt("/?modal=pi.chrome.me/notifications")} rel="noopener" target="_blank">
        {t("open")}
      </ButtonLink>
    </Stack>
  );
}
