# Subscriptions

Shows in your sidebar how much of each AI plan or credit you have used, and when it starts over.

[See how much of your plans is left](https://yassimba.github.io/loom/guides/pi-roam/#see-how-much-of-your-plans-is-left) has the steps.

## Change how it looks

The popover, bars, buttons, icons and logos are Pi Roam's own. `styles.module.css` only lays them out.

## Show the usage of another provider

A plugin of yours can add the usage of a model provider that Loom can't read, such as a gateway of your company. Contribute a `UsageSource` to the `UsageSources` registry from your server facet:

```ts
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { CompatibleKind } from "@earendil-works/pi-roam/v1/providers";
import { UsageSources } from "@yassimba/loom/subscriptions";

export default defineFacet((_host, self) => {
  self.contribute(UsageSources, [{ kind: CompatibleKind.name, read: async (provider, ctx) => null }]);
});
```

Add `@yassimba/loom` at an exact version to `dependencies` in your plugin's `package.json`. Pi Roam builds only the interface into your plugin, not the rest of Loom. [`contract.server.ts`](contract.server.ts) says what `read` answers.

Without Loom, or with a version that has no `UsageSources`, your plugin still loads. Pi Roam then writes `registry_undeclared` in its log.

## Where it comes from

A changed copy of Subscriptions 0.3.1 by [Justin Levine](https://github.com/jal-co/pi-roam-stuff), who based it on the plugin by [Rui Carmo](https://github.com/rcarmo/pi-roam-plugins). Both are under the [MIT license](LICENSE). The code that reads the providers' limits also has the [license of Kintsugi](KINTSUGI-LICENSE.txt). Turn off the original if you have it, or you see the limits twice.
