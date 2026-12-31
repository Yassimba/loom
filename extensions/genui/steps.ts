import { arr, described, num, obj, oneOf, openObject, opt } from "@earendil-works/pi-roam/v1";
import { binding, defineComponent } from "./contract.ts";
import { stepFields } from "./step.ts";

/** Open, because a drawing may add fields of its own to a step. */
const steps = described(arr(openObject(stepFields), { min: 1 }), "one list, written once: every part of the card gets the same steps and $step");
const step = opt(binding(described(num({ min: 0 }), "the step on show, from 0")));

export const Steps = defineComponent({
  name: "Steps",
  description: "Lets a person go through a story in steps, such as before, a failure and the fix. Other parts follow with the same $step",
  parameters: obj({
    steps,
    step,
    look: opt(
      described(
        oneOf("tabs", "player", "list"),
        "tabs: short names on top. player: one step at a time, under a big drawing. list: all steps to read, beside it",
      ),
    ),
  }),
});

export const Legend = defineComponent({
  name: "Legend",
  description: "What the colors and the numbered notes of a step mean, under a drawing that follows Steps",
  parameters: obj({ steps, step }),
});
