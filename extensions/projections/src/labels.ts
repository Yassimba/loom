type Named = { readonly id: string; readonly title: string };

/** Short names for tabs: `ci.yml` for `GitHub Actions jobs: ci.yml`, when others start the same and no two names end up equal. */
export function labelsOf(drawings: readonly Named[]): ReadonlyMap<string, string> {
  const split = drawings.map(({ id, title }) => {
    const [, kind, name] = /^(.+?): (.+)$/.exec(title) ?? [];
    return { id, title, kind, name };
  });
  const short = split.map(({ id, title, kind, name }) => {
    const isShared = kind !== undefined && split.filter((other) => other.kind === kind).length > 1;
    return { id, title, label: (isShared && name) || title };
  });
  const isAlone = (label: string) => short.filter((other) => other.label === label).length === 1;
  return new Map(short.map(({ id, title, label }) => [id, isAlone(label) ? label : title]));
}
