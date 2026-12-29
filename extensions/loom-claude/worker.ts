import { defineFacet, type KindName } from "@earendil-works/pi-roam/v1";
import { loadProvider } from "@earendil-works/pi-roam/v1/worker";
import { ModelProviderCode, type ModelProviderRequests } from "@earendil-works/pi-roam/v1/worker/providers";
import { withAnthropicOAuthShaping } from "@gotgenes/pi-anthropic-auth/oauth-transport";

/**
 * Request code for Roam's built-in Anthropic provider that shapes Claude subscription requests.
 * Roam still owns login, refresh and model discovery.
 */
const claudeRequests: ModelProviderRequests = {
  kind: "pi.providers.anthropic" as KindName,
  async load() {
    const provider = await loadProvider("anthropic");
    if (!provider) throw new Error("Roam has no built-in Anthropic provider");
    return withAnthropicOAuthShaping(provider);
  },
};

// Roam keeps the first request code registered for a provider kind, in plugin order: by the folder
// the plugin is installed in, and an installed plugin's folder sorts before the built-in `providers`.
export default defineFacet((_host, self) => {
  self.contribute(ModelProviderCode, [claudeRequests]);
});
