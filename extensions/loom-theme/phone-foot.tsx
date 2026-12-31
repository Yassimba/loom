// The sidebar's button under the message box on a phone. Pi's own is in the top corner, the hardest place to reach.

import { IconButton } from "@earendil-works/elanor-react";
import { MenuIcon, useMessages, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { PhoneLink } from "./area.tsx";
import { messages } from "./messages.ts";
import { ChatColor } from "./orb-project.tsx";
import "./phone-foot.css";
import { openSidebar } from "./sidebar-repair.ts";

/** Also holds `PhoneLink` and `ChatColor`: Pi draws only two plugins' parts here on a phone, and puts the rest in a menu. */
export function PhoneFoot({ where: { session } }: ComposerButtonProps) {
  const { t } = useMessages(messages);
  return (
    <>
      <PhoneLink />
      {session === undefined ? null : <ChatColor session={session} />}
      {useNarrowViewport() ? (
        <IconButton aria-label={t("showSidebar")} data-loom-sidebar="" density="compact" hierarchy="tertiary" onClick={openSidebar}>
          <MenuIcon />
        </IconButton>
      ) : null}
    </>
  );
}
