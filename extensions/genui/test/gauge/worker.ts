import { genuiExtension } from "@yassimba/loom/genui/worker";
import { CablePicker, Level, Outage } from "./components.ts";

let tries = 0;
export default genuiExtension({ title: "Test grid", guidance: "Get IDs with grid_search first." }, (genui) => {
  genui.registerComponent(Level);
  genui.registerComponent(CablePicker);
  genui.registerComponent(Outage, {
    loadViewData: ({ cable }) => {
      if (cable === "broken" && tries++ === 0) throw new Error("The grid did not answer.");
      return { closeAt: `Station of ${cable}` };
    },
  });
});
