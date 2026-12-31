import { arr, described, obj, oneOf, opt, str } from "@earendil-works/pi-roam/v1";

/** A color of a mark in light and in dark mode. A drawing uses the same, so that the legend fits it. */
export const markColors = {
  red: ["#a52d3a", "#c23542"],
  amber: ["#c47b16", "#db8e19"],
  green: ["#349735", "#3cb33d"],
  blue: ["#156ec7", "#3399eb"],
  purple: ["#5e10cb", "#a278dd"],
  grey: ["#4a5578", "#c4c7cd"],
} as const;

const id = str({ min: 1 });

/** What a step of a story holds. A drawing that follows the steps can take them with fields of its own: `obj({ ...stepFields, test })`. */
export const stepFields = {
  title: described(str({ min: 1 }), "a few words"),
  text: opt(str()),
  marks: opt(arr(obj({ ids: arr(id), color: oneOf("red", "amber", "green", "blue", "purple", "grey"), label: str({ min: 1 }) }))),
  notes: opt(arr(obj({ at: id, title: str({ min: 1 }), text: opt(str()) }))),
  arrows: opt(arr(obj({ from: id, to: id, label: opt(str()) }))),
  planned: opt(arr(obj({ from: id, to: id, label: str() }))),
};
