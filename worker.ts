import { defineFacet } from "@earendil-works/pi-roam/v1";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { claudeRequests } from "./extensions/loom-claude/roam.ts";

// Roam keeps the first request code registered for a provider kind, in plugin order: by the folder
// the plugin is installed in, and an installed plugin's folder sorts before the built-in `providers`.
export default defineFacet((_host, self) => {
  self.contribute(ModelProviderCode, [claudeRequests]);
});
