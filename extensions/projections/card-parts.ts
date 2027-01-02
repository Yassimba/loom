// What an agent can put in a card. It names a drawing, never what is in it: the card has Projections draw that.
import { arr, described, obj, opt } from "@earendil-works/pi-roam/v1";
import { binding, defineComponent } from "../genui/contract.ts";
import { Id, Picked, Revision } from "./own.ts";

export const Projection = defineComponent({
  name: "Projection",
  description: "A drawing of a system in the code (packages, CI jobs, database, API), or how a change reshaped it",
  parameters: obj({
    id: described(Id, "from the projections tool, or the $picked of a ProjectionList"),
    before: opt(described(Revision, "commit, tag or branch to compare with, such as main. Without it: the code as it is now")),
    after: opt(described(Revision, "commit, tag or branch. Without it: the files as they are now")),
    picked: opt(binding(described(Picked, "name of the clicked item"))),
  }),
});

export const ProjectionList = defineComponent({
  name: "ProjectionList",
  description: "Which drawings this repository has, so that the person can pick one",
  parameters: obj({ picked: opt(binding(described(Id, "id of the clicked drawing"))) }),
});

export const ProjectionTabs = defineComponent({
  name: "ProjectionTabs",
  description: "Several drawings in one card, a tab each. With before, each tab shows how much its drawing changed",
  parameters: obj({
    before: opt(described(Revision, "commit, tag or branch to compare with, such as main")),
    after: opt(described(Revision, "as in Projection")),
    ids: opt(described(arr(Id), "default: every drawing of the repository")),
    picked: opt(binding(described(Id, "id of the open drawing"))),
  }),
});

/** In the instructions of every chat. */
export const GUIDANCE =
  "Asked how a system in this repository fits together, or what a branch or commit does to it→draw it. Get its id with the projections tool first, and read there what the drawing says before you explain it. One drawing→Projection. More than one, or what a whole branch changes→a single ProjectionTabs, never a card for each. No fitting id→say so, or draw it yourself with Mermaid.";
