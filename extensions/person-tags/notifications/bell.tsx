import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import { useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useOpenCommandMenu } from "@earendil-works/pi-roam/v1/web/commands";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "../messages.ts";
import { BellIcon, BellOffIcon, BellOnIcon } from "./icons.tsx";
import { useBell } from "./my-bell.ts";
import { PausePage } from "./pages.tsx";

const ACTIVITY = ["activity"] as const;

const LOOKS = {
  off: { says: "bell", Icon: BellIcon },
  on: { says: "bellOn", Icon: BellOnIcon },
  always: { says: "bellAlways", Icon: BellOnIcon },
  muted: { says: "bellMuted", Icon: BellOffIcon },
  paused: { says: "bellPaused", Icon: BellOffIcon },
} as const;

export function BellButton({ where: { session, conversation } }: ComposerButtonProps) {
  const activity = useWorkspace(session, ACTIVITY);
  if (!session || activity.kind !== "ready") return null;
  const { main } = (activity.held.data.activity?.summary as SessionSummary | null) ?? {};
  if (main && conversation && main !== conversation) return null;
  return <SessionBell session={session} />;
}

function SessionBell({ session }: { session: SessionId }) {
  const { t } = useMessages(messages);
  const bell = useBell(session);
  const open = useOpenCommandMenu();
  if (!bell) return null;
  const { state, error, ask, decline, unmute } = bell;
  const { says, Icon } = LOOKS[state];
  const isToggle = state !== "muted" && state !== "paused";
  const press = { off: ask, on: decline, always: decline, muted: unmute, paused: () => open?.({ title: t("pause"), page: <PausePage /> }) }[state];
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        render={
          <IconButton
            aria-label={t(isToggle ? "bell" : says)}
            aria-pressed={isToggle ? state !== "off" : undefined}
            density="default"
            hierarchy="tertiary"
            onClick={press}
          />
        }
      >
        <Icon />
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner side="top">
          <Tooltip.Popup>{error ?? t(says)}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
