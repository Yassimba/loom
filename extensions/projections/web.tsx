import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { cardParts } from "./cards.tsx";
import { PaneToken, type Shown } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { Pane } from "./pane.tsx";
import { formatShown, parseShown } from "./src/route.ts";

const ProjectionsIcon = () => (
  <svg aria-hidden="true" fill="none" height="1em" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.8" viewBox="0 0 24 24" width="1em">
    <path d="M3 9.5h6v5H3zM15 4h6v5h-6zM15 15h6v5h-6zM9 12h3m3-5.500h-3v11h3" />
  </svg>
);

export default defineFacet((host, self) => {
  // They show only while GenUI is on: it draws them.
  cardParts.setup(host, self);
  self.contribute(Translations, messages.translations);
  self.contribute(SessionParts, [
    sidePart({
      token: PaneToken,
      title: messages.message("title"),
      icon: ProjectionsIcon,
      component: Pane,
      route: {
        parse: (pieces: readonly string[]): { value: Shown | undefined; inner: [] } | undefined => {
          if (pieces.length === 0) return { value: undefined, inner: [] };
          const value = parseShown(pieces);
          return value && { value, inner: [] };
        },
        format: (shown: Shown | undefined) => (shown ? formatShown(shown) : []),
      },
    }),
  ]);
});
