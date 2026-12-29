import { radiusNotifications } from "./plugin.ts";

export const messages = radiusNotifications.messages({
  en: {
    title: "Notifications through Radius",
    why: "Radius can't show notifications. Open Pi in a tab of its own and turn them on there.",
    iphone: "On an iPhone or iPad, first add that tab to your Home Screen and open it from there.",
    open: "Open Pi in its own tab",
  },
});
