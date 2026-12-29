import { defineFacet } from "@earendil-works/pi-roam/v1";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { followBudget } from "./extensions/autocompact/worker.ts";
import { claudeRequests } from "./extensions/loom-claude/roam.ts";
import { watchTags } from "./extensions/person-tags/worker.ts";

// Roam keeps the first request code registered for a provider kind, in plugin order: by the folder
// the plugin is installed in, and an installed plugin's folder sorts before the built-in `providers`.
export default defineFacet((host, self) => {
  followBudget(host);
  watchTags(host);
  self.contribute(ModelProviderCode, [claudeRequests]);
});
