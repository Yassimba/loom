// What the plugin's page and server share.

import { int } from "@earendil-works/pi-roam/v1";
import { themePlugin } from "./plugin.ts";

/**
 * A chat the person marked as unread: the time of its newest answer then (its summary's `answeredAt`); 0, and nothing
 * stored, for any other. It says nothing any more once a newer answer is there: Pi's own read mark then does.
 */
export const LeftUnread = themePlugin.mark("left-unread", int({ min: 0 }), 0);
