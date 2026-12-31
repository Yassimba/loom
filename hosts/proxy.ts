export const PROXY = ["HTTPS_PROXY", "https_proxy", "NO_PROXY", "no_proxy"];

/** Never mix the two sources: `https_proxy` from one would override `HTTPS_PROXY` from the other. */
export function proxyFrom(shell: ReadonlyMap<string, string | undefined>, server: NodeJS.ProcessEnv): Record<string, string> {
  const named = PROXY.some((name) => shell.get(name));
  return Object.fromEntries(
    PROXY.flatMap((name) => {
      const value = named ? shell.get(name) : server[name];
      return value ? [[name, value]] : [];
    }),
  );
}
