// Two of Pi's shared rows (its Settings, and every plugin that uses them), drawn another way with Elanor's own parts.
// The others are Elanor's already and only get a look, in `controls.css`.

import { Input, SegmentedControl } from "@earendil-works/elanor-react";
import { useNarrowViewport, ValueRow } from "@earendil-works/pi-roam/v1/web";
import type { InputRowProps, PickRowProps } from "@earendil-works/pi-roam/v1/web/kit";
import { type ComponentType, type ReactNode, useId } from "react";

/** What names a row's control: its words, and the line under them where there is one. */
function useWords(description: ReactNode) {
  const id = useId();
  const label = `${id}-label`;
  if (description === undefined) return { label, named: { "aria-labelledby": label }, line: {} };
  const by = `${id}-description`;
  return { label, named: { "aria-labelledby": label, "aria-describedby": by }, line: { description: <span id={by}>{description}</span> } };
}

/** Whether `options` fit in a row's end side by side. */
export function fits(options: readonly { readonly label: string }[]): boolean {
  return options.length > 1 && options.length <= 3 && options.reduce((sum, { label }) => sum + label.length, 0) <= 24;
}

/** A few short options side by side, others in a list at the value. On a phone Pi's sheet has the bigger targets. */
export const withPick = (BuiltIn: ComponentType<PickRowProps<string>>) =>
  function PickRow(props: PickRowProps<string>) {
    const { label, description, options, value, onPick, data, pending } = props;
    const narrow = useNarrowViewport();
    const words = useWords(description);
    if (narrow || onPick === undefined) return <BuiltIn {...props} />;
    if (pending === true || !fits(options) || !options.some((option) => option.value === value)) return <BuiltIn {...props} presentation="dropdown" />;
    return (
      <ValueRow
        {...words.line}
        control={
          <SegmentedControl.Root
            {...words.named}
            {...data}
            density="compact"
            // A press on the chosen one would clear it: a setting always has a value.
            onValueChange={([next]) => next !== undefined && next !== value && onPick(next)}
            value={[value]}
          >
            {options.map((option) => (
              <SegmentedControl.Item data-pick-option={option.value} key={option.value} value={option.value}>
                {option.label}
              </SegmentedControl.Item>
            ))}
          </SegmentedControl.Root>
        }
        label={<span id={words.label}>{label}</span>}
      />
    );
  };

export function InputRow({ label, description, value, onChange, onSubmit, placeholder, secret, autoFocus, end, data }: InputRowProps) {
  const id = useId();
  const words = useWords(description);
  return (
    <ValueRow
      {...words.line}
      control={
        <>
          <Input
            {...words.named}
            autoComplete="off"
            autoFocus={autoFocus}
            data-loom-field=""
            id={id}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) onSubmit?.();
            }}
            onValueChange={(next) => onChange(next)}
            placeholder={placeholder}
            type={secret === true ? "password" : "text"}
            value={value}
            {...data}
          />
          {end}
        </>
      }
      label={
        <label htmlFor={id} id={words.label}>
          {label}
        </label>
      }
    />
  );
}
