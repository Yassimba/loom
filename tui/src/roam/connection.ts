import {
  BACKGROUND_CONTEXT as ctx,
  createHost,
  LINK_PROTOCOL,
  TOKEN_PROTOCOL,
  Me,
  webSocketLink,
  type PiRoamPrincipal,
} from '@earendil-works/pi-roam/v1';

export class SignInRequired extends Error {
  constructor() {
    super('Sign in with loom login. If your sign-in expired, run loom logout first.');
  }
}

export async function connect(origin: string, token: string, lost: () => void) {
  if (!token) throw new SignInRequired();
  const host = createHost<PiRoamPrincipal>({ readyTimeout: 8000, onError: () => {} });
  const socket = new WebSocket(origin.replace('http:', 'ws:') + '/chord', [
    LINK_PROTOCOL,
    TOKEN_PROTOCOL + token,
  ]);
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
      const timer = setTimeout(() => fail(Error('Roam did not respond')), 8000);
      socket.onopen = () => {
        clearTimeout(timer);
        ok();
      };
      socket.onerror = () => {
        clearTimeout(timer);
        fail(Error('Cannot open Chord. Check Roam is running and your sign-in is valid.'));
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
      return { host, ctx, name: who.name, person: who.person as string, close };
    } finally {
      me.release();
    }
  } catch (e) {
    close();
    throw e;
  }
}
