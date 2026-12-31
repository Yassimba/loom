import { arr, described, int, obj, opt } from "@earendil-works/pi-roam/v1";
import { binding, defineComponent } from "../genui/contract.ts";
import { BeadId, Group } from "./contract.ts";

export const Bead = defineComponent({
  name: "Bead",
  description: "One bead: its title, its state and who works on it",
  parameters: obj({ id: BeadId }),
});

export const BeadList = defineComponent({
  name: "BeadList",
  description: "All beads of this project in one state, such as ready or blocked",
  parameters: obj({
    at: described(Group, "you = needs the person"),
    limit: opt(int({ min: 1, max: 20 })),
  }),
});

export const BeadProgress = defineComponent({
  name: "BeadProgress",
  description: "How much of an epic is done, and what is left",
  parameters: obj({ epic: BeadId }),
});

export const BeadPicker = defineComponent({
  name: "BeadPicker",
  description: "Lets the person pick one of several beads",
  parameters: obj({
    picked: opt(binding(BeadId)),
    ids: described(arr(BeadId, { min: 1, max: 12 }), "your best first"),
  }),
});

export const GUIDANCE =
  "These show beads live from br, and a click opens one. To name, ask about or report on beads→use these, never type titles or states yourself. They say all that is needed: add no heading or text around them, and use one per card. Question about a bead→put Bead above your options. Get ids from br.";
