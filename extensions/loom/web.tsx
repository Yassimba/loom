import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import type { SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import { ErrorLine, NeurologyIcon, SwitchRow, useAction, useHeld, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { type PreferenceControlProps, preferenceView, usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { adhdCommands } from "./adhd/commands.tsx";
import { Always, Mode } from "./adhd/contract.ts";
import { messages } from "./adhd/messages.ts";
import { loom } from "./plugin.ts";

export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  composerPart(self, { slot: "controls", part: loom.id("adhd-button"), component: ModeButton });
  adhdCommands(self);
  composerPart(self, {
    slot: "suggestions",
    part: loom.id("skills"),
    trigger: { character: "/", position: "start" },
    completes: { kind: "mentions", types: [SKILLS] },
  });
  preferenceView(self, {
    preference: Always,
    title: messages.message("always"),
    group: messages.message("answers"),
    description: messages.message("alwaysWhat"),
    component: AlwaysRow,
  });
});

/** Pi exports no constant for this. */
const SKILLS = "pi.prompt.skill";

const ACTIVITY = ["activity"] as const;
const ON = ["on"] as const;
const NOTHING = [] as const;

function ModeButton({ where: { session, conversation } }: ComposerButtonProps) {
  const { t } = useMessages(messages);
  const activity = useWorkspace(session, ACTIVITY);
  const hold = useHeld(Mode, { session: session ?? "" }, ON);
  const mode = hold.kind === "ready" ? hold.held : undefined;
  const [always] = usePreference(Always);
  const action = useAction(mode);
  const { main } = (activity.kind === "ready" ? (activity.held.data.activity?.summary as SessionSummary | null) : null) ?? {};
  if (!mode || (main && conversation && main !== conversation)) return null;
  const on = mode.data.on ?? always;
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        render={
          <IconButton
            aria-label={t("mode")}
            aria-pressed={on}
            density="default"
            hierarchy="tertiary"
            onClick={() => void action.run((ctx) => mode.plain.set({ on: !on }, ctx))}
            style={on ? { color: "var(--semantic-color-text-link)" } : undefined}
          />
        }
      >
        <NeurologyIcon />
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner side="top">
          <Tooltip.Popup>{action.error ?? t(on ? "on" : "off")}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

function AlwaysRow({ label, description }: PreferenceControlProps) {
  const [always, setAlways] = usePreference(Always);
  // `usePreference` rejects changes until it has loaded, but does not say when that is.
  const isLoaded = useHeld(MyPreferences, { key: Always.name }, NOTHING).kind === "ready";
  const action = useAction();
  return (
    <>
      <SwitchRow
        checked={always}
        description={description}
        disabled={!isLoaded || action.pending}
        label={label}
        onChange={(on) => void action.run((ctx) => setAlways(on, ctx))}
      />
      <ErrorLine text={action.error} />
    </>
  );
}
