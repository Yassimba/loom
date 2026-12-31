import { personTags } from "../plugin.ts";

/** The background script has its own folder, so it does not replace Pi's. */
export const WORKER_SCOPE = `${personTags.route("push")}/`;
export const WORKER_PATH = `${WORKER_SCOPE}worker.js`;
export const OPEN_MESSAGE = personTags.id("open-notification");
