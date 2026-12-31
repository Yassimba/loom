import {
  BACKGROUND_CONTEXT as ctx,
  createHost,
  LINK_PROTOCOL,
  SIGN_OUT_PATH,
  TOKEN_PROTOCOL,
  Me,
  webSocketLink,
  type PiRoamPrincipal,
} from '@earendil-works/pi-roam/v1';

export class SignInRequired extends Error {
  constructor() {
    super('Your sign-in to Pi Roam has ended. Sign in again with /login, or with loom login outside a chat.');
  }
}

/** This route answers 401 when a token is no longer valid. Roam's API does not export its name. */
const SIGNED_IN_PATH = SIGN_OUT_PATH.replace(/sign-out$/, 'signed-in');

/** Whether Roam refuses `token`. The socket can't tell: it closes the same way when Roam is down. */
async function refuses(origin: string, token: string, headers?: Record<string, string>) {
  const answer = await fetch(origin + SIGNED_IN_PATH, {
    headers: { ...headers, authorization: `Bearer ${token}` },
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  }).catch(() => undefined);
  return answer?.status === 401;
}

export async function connect(
  origin: string,
  token: string,
  lost: () => void,
  headers?: Record<string, string>,
) {
  if (!token) throw new SignInRequired();
  const timeoutMs = headers ? 20_000 : 8000;
  const host = createHost<PiRoamPrincipal>({ readyTimeout: timeoutMs, onError: () => {} });
  // Node accepts `headers` here, but its types don't.
  const socket = new WebSocket(origin.replace(/^http/, 'ws') + '/chord', {
    protocols: [LINK_PROTOCOL, TOKEN_PROTOCOL + token],
    ...(headers && { headers }),
  } as unknown as string[]);
  let active = false;
  socket.addEventListener('close', () => {
    if (active) lost();
  });
  const close = () => {
    active = false;
    socket.close();
    void host.close(ctx).catch(() => {});
  };
  try {
    await new Promise<void>((ok, fail) => {
      const timer = setTimeout(() => fail(Error('Pi Roam did not respond')), timeoutMs);
      socket.onopen = () => {
        clearTimeout(timer);
        ok();
      };
      // The close event has an error code. The error event has nothing.
      socket.onclose = ({ code, reason }) => {
        clearTimeout(timer);
        fail(Error(`Connection to ${socket.url} closed with code ${code}. ${reason}`.trim()));
      };
    });
    host.connect(webSocketLink(socket), { principal: { kind: 'server' } }, ctx);
    await host.load([], ctx);
    const me = await host.get(Me, {}, ctx);
    try {
      const watch = await me.me.watch(ctx);
      const who = watch.value;
      await watch.stop();
      if (who.kind !== 'person') throw new SignInRequired();
      if (socket.readyState !== WebSocket.OPEN) throw Error('Connection closed during sign-in.');
      active = true;
      return { host, ctx, name: who.name, person: who.person, close };
    } finally {
      me.release();
    }
  } catch (e) {
    close();
    if (e instanceof SignInRequired) throw e;
    if (await refuses(origin, token, headers)) throw new SignInRequired();
    throw Error(
      headers
        ? 'Could not connect to Pi Roam through Radius. Check that the computer it runs on is awake and online, or choose another with loom login.'
        : `Could not connect to Pi Roam. Check that it is open on this computer.`,
      { cause: e },
    );
  }
}
