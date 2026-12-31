import { genuiExtension } from "@yassimba/loom/genui/web";
import { CablePicker, Level, Outage } from "./components.ts";

export default genuiExtension((genui) => {
  genui.registerRenderer(Level, ({ parameters: { label, percent } }) => {
    if (percent > 1000) throw new Error("too much");
    return <meter aria-label={label} max={100} value={percent} />;
  });
  genui.registerRenderer(CablePicker, ({ parameters, set }) => (
    <p>
      {["A1", "broken"].map((cable) => (
        <button aria-pressed={parameters.cable === cable} key={cable} onClick={() => set("cable", cable)} type="button">
          Cable {cable}
        </button>
      ))}
    </p>
  ));
  genui.registerRenderer(Outage, ({ parameters, viewData }) => <p data-outage={parameters.cable}>Close the switch at {viewData.closeAt}</p>);
});
