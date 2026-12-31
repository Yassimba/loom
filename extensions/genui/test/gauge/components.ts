import { num, obj, oneOf, opt, str } from "@earendil-works/pi-roam/v1";
import { binding, defineComponent } from "@yassimba/loom/genui";

export const Level = defineComponent({
  name: "Level",
  description: "How full something is, against its limit",
  parameters: obj({ label: str(), percent: num({ min: 0 }), tone: opt(oneOf("calm", "alarm")) }),
});

export const CablePicker = defineComponent({
  name: "CablePicker",
  description: "Lets a person pick a cable",
  parameters: obj({ cable: opt(binding(str())) }),
});

export const Outage = defineComponent({
  name: "Outage",
  description: "What loses its power when a cable fails",
  parameters: obj({ cable: str() }),
  viewData: obj({ closeAt: str() }),
});
