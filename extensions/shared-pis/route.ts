import { type Contract, type Host, MyMarks, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { type Places, piIn } from "./shared-session.ts";

export type PageHost = Host<PiRoamPrincipal>;
/** Stored on the page, because a plugin update reloads this script while open views keep using the old hosts. */
export type Routes = { places: Places; readonly hosts: Map<string, PageHost>; routed: boolean };
type Hold = (Type: Contract, params: unknown, ...rest: unknown[]) => object;
type ListsProviders = { readonly providers: { readonly value: readonly string[] } };

/** The page asks for a provider's models by the provider's id only. This knows which Pi listed that provider. */
class ProviderPis {
  readonly #lists = new Map<string, { ref: ListsProviders; pi: string | undefined }>();

  add(params: unknown, ref: ListsProviders, pi: string | undefined) {
    this.#lists.set(JSON.stringify(params), { ref, pi });
  }

  /** Reads the lists now. A watch would tell of a provider later than the page asks for its models. */
  piOf(params: unknown): string | undefined {
    const provider = (params as { provider?: unknown } | null)?.provider;
    if (typeof provider !== "string") return undefined;
    const listed = [...this.#lists.values()].filter(({ ref }) => providersIn(ref).includes(provider));
    // Another Pi can't take over a provider that this Pi listed.
    return listed.some(({ pi }) => pi === undefined) ? undefined : listed[0]?.pi;
  }
}

/** Reading a list that has not loaded yet throws. */
function providersIn(ref: ListsProviders): readonly string[] {
  try {
    return ref.providers.value;
  } catch {
    return [];
  }
}

export function route(host: PageHost, state: Routes) {
  if (state.routed) return;
  state.routed = true;
  const { hosts } = state;
  const providers = new ProviderPis();
  const own = host as unknown as { hold: Hold; get: Hold };
  for (const name of ["hold", "get"] as const) {
    const ask = own[name].bind(host);
    own[name] = (Type, params, ...rest) => {
      const pi = Type.kind === "remote" ? (piIn(params, state.places) ?? providers.piOf(params)) : undefined;
      const other = pi === undefined ? undefined : (hosts.get(pi) as unknown as typeof own | undefined);
      const ref = other ? other[name](Type, params, ...rest) : ask(Type, params, ...rest);
      if (name === "hold" && Type.name === SessionModels.name) providers.add(params, ref as ListsProviders, other && pi);
      if (other) return ref;
      return name === "hold" && Type.name === MyMarks.name ? marks(ref as Marks, state) : ref;
    };
  }
}

type Marks = { set(args: unknown, context: unknown): Promise<unknown> };
/** Marks name their workspace only when set, so pick the Pi at that moment. */
function marks(ref: Marks, state: Routes): object {
  return new Proxy(ref, {
    get(target, key) {
      if (key === "set")
        return async (args: unknown, context: never) => {
          const pi = piIn(args, state.places);
          const other = pi === undefined ? undefined : state.hosts.get(pi);
          if (!other) return target.set(args, context);
          const theirs = await other.get(MyMarks, {}, context);
          return theirs.set(args as never, context).finally(() => theirs.release());
        };
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
