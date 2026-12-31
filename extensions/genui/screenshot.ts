import { arr, described, num, obj, oneOf, opt, str } from "@earendil-works/pi-roam/v1";
import { binding, defineComponent } from "./contract.ts";

const percent = num({ min: 0, max: 100 });

export const Screenshot = defineComponent({
  name: "Screenshot",
  description: "A picture file of this computer, with numbered notes on it",
  parameters: obj({
    path: described(str({ min: 1 }), "png, jpg, webp or gif"),
    notes: opt(
      described(
        arr(
          obj({
            x: percent,
            y: percent,
            width: opt(percent),
            height: opt(percent),
            title: str(),
            text: opt(str()),
            color: opt(oneOf("info", "success", "warning", "danger")),
          }),
        ),
        "x, y, width, height: percent of the picture, from its top left. Without a size it is a point",
      ),
    ),
    picked: opt(binding(described(num(), "number of the clicked note, from 1"))),
  }),
});
