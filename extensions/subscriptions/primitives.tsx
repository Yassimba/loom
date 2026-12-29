// The interface parts this plugin draws with, and their look (`primitives.css`). Behaviour comes from Radix, bundled in `radix.js`.
import type { ComponentProps, ComponentType, CSSProperties, ReactElement, ReactNode } from "react";
import { Popover as RadixPopover, Progress as RadixProgress, Switch as RadixSwitch, Tooltip as RadixTooltip, Slot } from "./radix.js";
import "./primitives.css";

type PartProps<Element extends "button" | "div"> = ComponentProps<Element> & { readonly asChild?: boolean };

type PopupRootProps = { readonly open?: boolean; readonly onOpenChange?: (open: boolean) => void; readonly children: ReactNode };

type PlacedProps = PartProps<"div"> & {
  readonly side?: "top" | "right" | "bottom" | "left";
  readonly align?: "start" | "center" | "end";
  readonly sideOffset?: number;
  /** How near it may come to the window's edge. */
  readonly collisionPadding?: number;
};

/** `Part`, with the name its styles find it by. */
function named<Props extends object>(name: string, Part: ComponentType<Props>) {
  return (props: Props): ReactElement => <Part {...props} data-primitive={name} />;
}

type ButtonProps = PartProps<"button"> & {
  readonly variant?: "primary" | "secondary" | "outline" | "ghost" | "danger" | "link";
  readonly size?: "tiny" | "small" | "medium";
  /** Holds an icon alone, so it needs an `aria-label`. */
  readonly iconOnly?: boolean;
};

export function Button({ variant = "primary", size = "medium", iconOnly = false, asChild = false, type = "button", ...props }: ButtonProps) {
  const shared = { ...props, "data-icon-only": iconOnly ? "" : undefined, "data-primitive": "button", "data-size": size, "data-variant": variant };
  return asChild ? <Slot.Root {...shared} /> : <button {...shared} type={type} />;
}

type SwitchProps = Omit<ComponentProps<"button">, "onChange" | "value"> & {
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
  readonly size?: "small" | "medium";
};

export function Switch({ size = "medium", ...props }: SwitchProps) {
  return (
    <RadixSwitch.Root {...props} data-primitive="switch" data-size={size}>
      <RadixSwitch.Thumb data-primitive="switch-thumb" />
    </RadixSwitch.Root>
  );
}

export function Progress({ value, ...props }: ComponentProps<"div"> & { readonly value: number }) {
  const done = Math.min(100, Math.max(0, value));
  return (
    <RadixProgress.Root {...props} data-primitive="progress" value={done}>
      <RadixProgress.Indicator data-primitive="progress-indicator" style={{ inlineSize: `${done}%` }} />
    </RadixProgress.Root>
  );
}

/** What went wrong, where it did. Draws nothing without a text. */
export function ErrorLine({ text }: { readonly text: string | undefined }) {
  return text ? (
    <div data-primitive="alert" data-tone="danger" role="alert">
      <div data-primitive="alert-description">{text}</div>
    </div>
  ) : null;
}

/** Radix's measures under names that `primitives.css` and the layout classes use for any part. */
function measures(part: "popover" | "tooltip", style?: CSSProperties) {
  const own = {
    "--available-height": `var(--radix-${part}-content-available-height)`,
    "--origin": `var(--radix-${part}-content-transform-origin)`,
  };
  return { ...own, ...style };
}

function PopoverContent({ style, sideOffset = 4, collisionPadding = 8, ...props }: PlacedProps) {
  return (
    <RadixPopover.Portal>
      <RadixPopover.Content
        {...props}
        collisionPadding={collisionPadding}
        data-primitive="popover-content"
        sideOffset={sideOffset}
        style={measures("popover", style)}
      />
    </RadixPopover.Portal>
  );
}

/** Give `Root` the state of `usePopup`, so that Back closes it. */
export const Popover = {
  Root: RadixPopover.Root as ComponentType<PopupRootProps>,
  Trigger: named("popover-trigger", RadixPopover.Trigger),
  Content: PopoverContent,
};

function TooltipContent({ style, sideOffset = 4, collisionPadding = 8, ...props }: PlacedProps) {
  return (
    <RadixTooltip.Portal>
      <RadixTooltip.Content
        {...props}
        collisionPadding={collisionPadding}
        data-primitive="tooltip-content"
        sideOffset={sideOffset}
        style={measures("tooltip", style)}
      />
    </RadixTooltip.Portal>
  );
}

/** Around several tooltips: after the first, the others show at once. */
function TooltipGroup({ delay, hoverable, children }: { readonly delay: number; readonly hoverable: boolean; readonly children: ReactNode }) {
  return (
    <RadixTooltip.Provider delayDuration={delay} disableHoverableContent={!hoverable} skipDelayDuration={300}>
      {children}
    </RadixTooltip.Provider>
  );
}

/** Stands in a `Group`. */
export const Tooltip = {
  Root: RadixTooltip.Root as ComponentType<PopupRootProps>,
  Trigger: named("tooltip-trigger", RadixTooltip.Trigger),
  Content: TooltipContent,
  Group: TooltipGroup,
};
