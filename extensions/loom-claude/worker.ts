import { defineFacet, type KindName } from "@earendil-works/pi-roam/v1";
import { loadProvider } from "@earendil-works/pi-roam/v1/worker";
import { ModelProviderCode, type ModelProviderRequests } from "@earendil-works/pi-roam/v1/worker/providers";
import { withAnthropicOAuthShaping } from "@gotgenes/pi-anthropic-auth/oauth-transport";

const claudeRequests: ModelProviderRequests = {
  kind: "pi.providers.anthropic" as KindName,
  async load() {
    const provider = await loadProvider("anthropic");
    if (!provider) throw new Error("Pi Roam has no built-in Anthropic provider");
    return withAnthropicOAuthShaping(provider);
  },
};

// Pi Roam uses the first request code for a provider, in order of plugin folder. This replaces the built-in one,
// because an installed plugin's folder sorts before `providers`.
export default defineFacet((_host, self) => {
  self.contribute(ModelProviderCode, [claudeRequests]);
});
