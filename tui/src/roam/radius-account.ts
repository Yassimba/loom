import {
  type AuthInteraction,
  createProcessLoginTerminal,
  getRadiusGatewayUrl,
  ModelRuntime,
  radiusProvider,
} from '../pi.ts';
import { askRoam } from './auth.ts';
import { privatePath } from './private-file.ts';

/** A Pi Roam that a person may open through Radius. */
export type RadiusPi = {
  server: string;
  organization: string;
  name: string;
  online: boolean;
  /** Whose it is, when somebody shares it with them. */
  sharedBy?: string;
};

const PROVIDER = 'radius';

const unreachable = (host: string, cause: unknown) =>
  Error(`${host} cannot be reached. Check the internet connection of this computer, and try again.`, {
    cause,
  });

/** Asks Radius, or a Pi Roam behind it. A request it sends elsewhere fails, unless `init` says otherwise. */
export async function request(url: URL | string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20_000), ...init });
  } catch (cause) {
    throw unreachable(new URL(url).host, cause);
  }
}

/** The ones that are on first. */
const inOrder = (pis: RadiusPi[]) =>
  pis.sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));

type Listing = {
  kind: string;
  organization: { id: string };
  pis: {
    server: string;
    name?: string;
    status: string;
    shared?: boolean;
    organization?: { id: string; name: string };
  }[];
};

/**
 * What the Pi Roam on this computer may open, with the sign-in to Radius it has itself, and not it itself. Nothing when
 * it does not run or has no sign-in.
 */
export async function pisOfRoam(): Promise<RadiusPi[] | undefined> {
  const [listing, self] = await Promise.all([
    askRoam<Listing>('radius-pis'),
    askRoam<{ server: string | null }>('radius-status'),
  ]);
  if (listing?.kind === 'notEnabled') return [];
  if (listing?.kind !== 'pis') return;
  return inOrder(
    listing.pis
      .filter(({ server }) => server !== self?.server)
      .map(({ server, name, status, shared, organization }) => ({
        server,
        organization: (organization ?? listing.organization).id,
        name: name || 'Pi Roam',
        online: status !== 'offline',
        ...(shared && organization && { sharedBy: organization.name }),
      })),
  );
}

/** A sign-in to Radius of Loom's own, for when that Pi Roam has none. Pi makes, renews and keeps it. */
let account: Promise<ModelRuntime> | undefined;
const radius = () =>
  (account ??= (async () => {
    const authPath = privatePath('radius.json');
    const runtime = await ModelRuntime.create({ authPath, modelsPath: null, refreshOnCreate: false });
    // Signs in where it asks later, also when that is another Radius than Pi's own.
    runtime.registerNativeProvider(radiusProvider({ gateway: getRadiusGatewayUrl() }));
    return runtime;
  })());

/** Signs in to Radius. `asking` shows what it says and asks. */
export async function signInToRadius(asking: AuthInteraction) {
  try {
    await (await radius()).login(PROVIDER, 'oauth', asking);
  } catch (error) {
    // What Node says when it reaches nobody. Pi passes it on as it is.
    if ((error as Error).message !== 'fetch failed') throw error;
    throw unreachable(new URL(getRadiusGatewayUrl()).host, error);
  }
}

/** Asks on a plain terminal: in the browser, or with a code to confirm on another device. */
export function onTerminal(byCode: boolean): AuthInteraction {
  const stop = new AbortController();
  const terminal = createProcessLoginTerminal(() => stop.abort());
  return {
    signal: stop.signal,
    async prompt(prompt) {
      if (prompt.type === 'select') return byCode ? 'device-code' : 'browser';
      const signal = AbortSignal.any([stop.signal, ...(prompt.signal ? [prompt.signal] : [])]);
      return terminal.question(
        'If the browser is on another computer, paste its final address here: ',
        signal,
      );
    },
    notify(event) {
      if (event.type === 'auth_url') {
        terminal.write(`Sign in to Radius in your browser. If it does not open, go to:\n\n  ${event.url}\n`);
        terminal.openUrl(event.url);
      } else if (event.type === 'device_code')
        terminal.write(
          `On any device, open ${event.verificationUriComplete ?? event.verificationUri}\nand check that it shows this code: ${event.userCode}\n`,
        );
    },
  };
}

export const signOutOfRadius = async () => (await radius()).logout(PROVIDER);

/** Asks Radius something as the person Loom signed in. Nothing when Radius does not have or offer it. */
async function ask<T>(method: 'GET' | 'POST', path: string): Promise<T | undefined> {
  const signedIn = await (await radius()).getAuth(PROVIDER).catch(() => undefined);
  const key = signedIn?.auth.apiKey;
  const ended = 'Your sign-in to Radius has ended. Run loom login.';
  if (!key) throw Error(ended);
  const response = await request(new URL(path, getRadiusGatewayUrl()), {
    method,
    headers: { accept: 'application/json', authorization: `Bearer ${key}` },
  });
  if (response.status === 404) return;
  if (response.status === 401) throw Error(ended);
  if (!response.ok) throw Error(`Radius answered ${response.status}.`);
  return (await response.json()) as T;
}

type Servers = {
  servers: {
    serverId: string;
    kind: string;
    name?: string;
    status: string;
    shared?: boolean;
    organization: { id: string; name: string };
  }[];
};

/** What the person Loom signed in to Radius may open: their own Pi Roams and those shared with them. */
export async function pisOfAccount(): Promise<RadiusPi[]> {
  const answer = await ask<Servers>('GET', '/v1/pi/servers?kind=pi');
  return inOrder(
    (answer?.servers ?? [])
      .filter(({ kind }) => kind === 'pi')
      .map(({ serverId: server, name, status, shared, organization }) => ({
        server,
        organization: organization.id,
        name: name || 'Pi Roam',
        online: status !== 'offline',
        ...(shared && { sharedBy: organization.name }),
      })),
  );
}

/** The address that opens a Pi Roam once, by either sign-in. Nothing when neither may open it. */
export async function openPi(server: string, organization: string): Promise<string | undefined> {
  const grant = await askRoam<{ kind: string; url: string }>('radius-open', {
    server,
    organization,
    path: '/',
  });
  if (grant?.kind === 'grant') return grant.url;
  // Another account may have been chosen here than the one that Pi Roam has.
  const at = `/v1/pi/servers/${encodeURIComponent(organization)}/${encodeURIComponent(server)}/open?path=%2F`;
  return (
    await ask<{ url: string }>('POST', at).catch((error) => {
      if (grant?.kind === 'notFound') return;
      throw error;
    })
  )?.url;
}
