# Subscriptions

Shows in your sidebar how much of each AI plan or credit you have used, and when it starts over.

[See how much of your plans is left](https://yassimba.github.io/loom/guides/pi-roam/#see-how-much-of-your-plans-is-left) has the steps.

## Change how it looks

- `primitives.tsx` and `primitives.css` are the buttons, bars and popovers.
- `drawn/layout.css` holds the classes that the `className`s use. Tailwind made it, but nothing builds it here: to use a class it lacks, add a rule for that class to the file.
- `radix.js` and `drawn/icons.js` are bundles of [Radix Primitives](https://www.radix-ui.com/primitives) with [cmdk](https://cmdk.paco.me), and of [Lucide](https://lucide.dev). Don't edit them.

## Where it comes from

A changed copy of Subscriptions 0.3.1 by [Justin Levine](https://github.com/jal-co/pi-roam-stuff), who based it on the plugin by [Rui Carmo](https://github.com/rcarmo/pi-roam-plugins). Parts of Justin's Primitives plugin are in it. Both are under the [MIT license](LICENSE). The code that reads the providers' limits also has the [license of Kintsugi](KINTSUGI-LICENSE.txt). Turn off the original if you have it, or you see the limits twice.
