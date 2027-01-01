import {
  type Context,
  type FacetHost,
  type JsonValue,
  type PersonId,
  type PiRoamPrincipal,
  type Preference,
  reportError,
  type SignInId,
  type StoreSelf,
  sleep,
  until,
  Workspace,
  type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MyPreferences, readPreferenceValue } from "@earendil-works/pi-roam/v1/preferences";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { type Choices, Level, Muted, type News, PausedUntil, rings } from "./choices.ts";
import { Devices, Looking } from "./contract.ts";
import { notify } from "./notify.ts";

const RETRY_MS = 15_000;
const TRIES = 4;

type Note = Pick<News, "kind" | "bell"> & { workspace: WorkspaceId; title: string; body: string; path: string; tag: string };

export function teller(host: FacetHost<PiRoamPrincipal>, self: Pick<StoreSelf<PiRoamPrincipal>, "get" | "registry">) {
  const devices = self.get(Devices, {});
  const runtime = self.registry(ServerRuntime);

  const choicesOf = (person: PersonId, ctx: Context): Promise<Choices> =>
    runtime.value.host.root(
      async (as) => {
        const read = async <T extends JsonValue>(preference: Preference<T>) => {
          const { current } = await as.get(MyPreferences, { key: preference.name });
          return readPreferenceValue(preference, current.value);
        };
        return { level: await read(Level), pausedUntil: await read(PausedUntil), muted: await read(Muted) };
      },
      ctx,
      // Read as the person, because Pi shows preferences to nobody else.
      { principal: { kind: "person", person, name: "" } },
    );
  const placesOf = (workspace: WorkspaceId, ctx: Context) =>
    runtime.value.host.root(async (root) => {
      const places = [workspace];
      const parentOf = async (at: WorkspaceId): Promise<WorkspaceId | null | undefined> =>
        (await until((await root.get(Workspace, { workspace: at })).info, () => true, root)).parent;
      for (let at = await parentOf(workspace); at; at = await parentOf(at)) places.push(at);
      return places;
    }, ctx);

  return async (person: PersonId, { workspace, kind, bell, ...message }: Note, ctx: Context) => {
    const looking = host
      .references(Looking)
      .value.some(({ params, principal }) => params.workspace === workspace && principal?.kind === "person" && principal.person === person);
    if (looking && kind !== "tag") return;
    const failed = (error: unknown) => ctx.abortSignal?.aborted || reportError("person-tags: can't show a notification", error, ctx);
    const send = async (signIn: SignInId) => {
      for (let tries = 1; (await devices.send({ signIn, ...message }, ctx)) === "failed" && tries < TRIES; tries++) await sleep(tries * RETRY_MS, ctx);
    };
    try {
      const [choices, path] = await Promise.all([choicesOf(person, ctx), placesOf(workspace, ctx)]);
      if (!rings(choices, { kind, path, bell }, Date.now())) return;
    } catch (error) {
      failed(error);
    }
    const { owner, on, sound, tagSound } = devices.computer.value;
    const theirs = Object.entries(devices.all.value).filter(([, device]) => device.person === person);
    const sending = theirs.map(([signIn]) => send(signIn as SignInId));
    if (person === owner && on) sending.push(notify(message.title, message.body, (kind === "tag" && tagSound) || sound));
    await Promise.all(sending.map((one) => one.catch(failed)));
  };
}
