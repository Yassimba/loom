import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DrawIcon, Recommended, thingPage } from "@earendil-works/pi-roam/v1/web";
import { thingMention } from "@earendil-works/pi-roam/v1/web/mentions";
import { agentGraph } from "./agent-graph/agent-graph.tsx";
import { messages as graphMessages } from "./agent-graph/contract.ts";
import { BOARD_READ, BoardScreen } from "./board.tsx";
import { BoardKind, BoardView } from "./contract.ts";
import { messages } from "./messages.ts";
import { openingBoards } from "./open-board.tsx";
import { boardToolCards } from "./tool-cards.tsx";

export default defineFacet((_host, self) => {
  const title = messages.message("kind");
  thingPage(self, BoardKind, {
    title,
    icon: DrawIcon,
    // Kept while another tab shows: opening it again would lose the place on the board and what can be undone.
    views: [{ id: BoardView, title, area: "main", component: BoardScreen, read: BOARD_READ, keepMounted: true }],
  });
  thingMention(self, BoardKind, { title, icon: DrawIcon });
  boardToolCards(self);
  openingBoards(self);
  agentGraph(self);
  // Offered under "+" in a session.
  self.contribute(Recommended, [{ place: SessionWorkspace, kinds: [BoardKind] }]);
  self.contribute(Translations, [...messages.translations, ...graphMessages.translations]);
});
