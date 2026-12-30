import {
  arr,
  BACKGROUND_CONTEXT,
  type Context,
  checkValue,
  createHost,
  type Host,
  type JsonValue,
  LINK_PROTOCOL,
  lit,
  obj,
  oneOf,
  opt,
  type PiRoamPrincipal,
  type Schema,
  SIGN_OUT_PATH,
  type Static,
  str,
  TOKEN_PROTOCOL,
  webSocketLink,
} from "@earendil-works/pi-roam/v1";
import { type ServerCommand, WebSocket } from "@earendil-works/pi-roam/v1/server";

const SIGN_IN_PATHS = ["/_pi-roam/sign-in/radius/", "/_p4/sign-in/radius/"];
const TIMEOUT = 20_000;
const AGENT = "Shared sessions, a plugin of another Pi";

type Commands = ReadonlyMap<string, ServerCommand>;
const open = <T>(schema: Schema<T>) => ({ ...schema, additionalProperties: true }) as Schema<T>;
const Listed = open(
  obj({
    server: str(),
    name: opt(str()),
    status: oneOf("online", "offline", "unknown"),
    shared: opt(lit(true)),
    organization: opt(open(obj({ id: str(), name: str() }))),
  }),
);
const Listing = open(obj({ kind: lit("pis"), pis: arr(Listed) }));
const Grant = open(obj({ kind: lit("grant"), url: str() }));
export type ListedPi = Static<typeof Listed>;

async function ask<T>(commands: Commands, name: string, answer: Schema<T>, ctx: Context, args?: JsonValue): Promise<T | undefined> {
  const value: unknown = await commands.get(name)?.run(ctx, args);
  return checkValue(answer, value) === undefined ? (value as T) : undefined;
}

export async function listShared(commands: Commands, ctx: Context): Promise<ListedPi[]> {
  const listing = await ask(commands, "radius-pis", Listing, ctx);
  return listing?.pis.filter((pi) => pi.shared && pi.organization) ?? [];
}

type Pass = { origin: string; cookie: string };
export type Door = Pass & {
  signIn(): Promise<string>;
  signOut(token: string): Promise<boolean>;
  connect(token: string, ctx: Context): Promise<Connection>;
};

export async function enter(commands: Commands, { server, organization }: ListedPi, ctx: Context): Promise<Door> {
  const grant = await ask(commands, "radius-open", Grant, ctx, { server, path: "/", organization: organization?.id ?? "" });
  if (!grant) throw Error("Radius refused access. Sign in under Global → Radius.");
  const opened = await fetch(grant.url, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT) });
  const cookie = opened.headers
    .getSetCookie()
    .map((line) => line.split(";", 1)[0])
    .join("; ");
  if (!cookie) throw Error(`Radius refused access (HTTP ${opened.status}).`);
  const pass = { origin: new URL(grant.url).origin, cookie };
  return { ...pass, signIn: () => signIn(pass), signOut: (token) => signOut(pass, token), connect: (token, ctx) => connect(pass, token, ctx) };
}

async function signIn({ origin, cookie }: Pass): Promise<string> {
  for (const path of SIGN_IN_PATHS) {
    const answer = await fetch(origin + path, {
      method: "POST",
      headers: { cookie, origin, "user-agent": AGENT },
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const body = (await answer.json().catch(() => undefined)) as { token?: unknown; refused?: unknown } | undefined;
    if (typeof body?.token === "string") return body.token;
    if (body?.refused === "no-access") throw Error("You no longer have access. Ask the owner to share it again.");
  }
  throw Error("Sign-in failed.");
}

async function signOut({ origin, cookie }: Pass, token: string): Promise<boolean> {
  try {
    const { status } = await fetch(origin + SIGN_OUT_PATH, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, cookie, origin },
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT),
    });
    return status < 500;
  } catch {
    return false;
  }
}

export const dial = ({ origin, cookie }: Pass, token: string) =>
  new WebSocket(`${origin.replace(/^http/, "ws")}/chord`, [LINK_PROTOCOL, TOKEN_PROTOCOL + token], {
    headers: { cookie, origin, "user-agent": AGENT },
    handshakeTimeout: TIMEOUT,
  });

export type Connection = { host: Host<PiRoamPrincipal>; closed: Promise<void>; close(): void };

async function connect(pass: Pass, token: string, ctx: Context): Promise<Connection> {
  const socket = dial(pass, token);
  const closed = new Promise<void>((done) => socket.once("close", () => done()));
  const opened = new Promise<void>((ok, fail) => {
    socket.once("open", ok);
    socket.once("error", fail);
  });
  socket.on("error", () => socket.close());
  const host = createHost<PiRoamPrincipal>({ readyTimeout: TIMEOUT, onError: () => {} });
  const close = () => {
    socket.close();
    void host.close(BACKGROUND_CONTEXT).catch(() => {});
  };
  try {
    // Listen before the socket opens, or the first message can get lost.
    host.connect(webSocketLink(socket as unknown as Parameters<typeof webSocketLink>[0]), { principal: { kind: "server" } }, ctx);
    await opened;
    await host.load([], ctx);
  } catch (error) {
    close();
    throw error;
  }
  return { host, closed, close };
}
