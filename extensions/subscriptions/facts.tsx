import type { Fact } from "./limits.ts";

export function Facts({ facts }: { readonly facts: readonly Fact[] }) {
  if (facts.length === 0) return null;
  return (
    <dl className="flex flex-col gap-1 text-xs">
      {facts.map(([label, value]) => (
        <div className="flex justify-between gap-3" key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="text-end tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
