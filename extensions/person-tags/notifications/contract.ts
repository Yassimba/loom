import {
  arr,
  bool,
  map,
  method,
  nul,
  obj,
  oneOf,
  opt,
  PersonId,
  Server,
  SessionId,
  SignInId,
  type Static,
  str,
  union,
  WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { personTags } from "../plugin.ts";

export const PushAddress = obj({
  endpoint: str({
    max: 2048,
    pattern:
      "^https://(fcm\\.googleapis\\.com|jmt17\\.google\\.com|([a-z0-9-]+\\.)+(push\\.services\\.mozilla\\.com|notify\\.windows\\.com|push\\.apple\\.com))/[!-~]+$",
  }),
  p256dh: str({ pattern: "^[A-Za-z0-9_-]{87}=?$" }),
  auth: str({ pattern: "^[A-Za-z0-9_-]{22}={0,2}$" }),
});
export type PushAddress = Static<typeof PushAddress>;

export const Device = obj({ person: PersonId, origin: str(), address: PushAddress });
export type Device = Static<typeof Device>;

export const Sent = oneOf("sent", "gone", "failed");

export const Devices = personTags.local("devices", {
  version: 1,
  params: {},
  members: {
    key: str(),
    all: map(Device),
    computer: obj({ owner: str(), on: bool(), sound: str(), tagSound: str() }),
    setComputer: method(obj({ on: opt(bool()), sound: opt(str()), tagSound: opt(str()) })),
    put: method(obj({ signIn: SignInId, device: Device })),
    remove: method(obj({ signIns: arr(SignInId) })),
    send: method(obj({ signIn: SignInId, title: str(), body: str(), path: str(), tag: str() }), Sent),
  },
});

export const MyDevices = personTags.remote("my-devices", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({ person: PersonId }),
  state: {
    key: str(),
    on: arr(SignInId),
    computer: union([bool(), nul()]),
    sound: union([obj({ picked: str(), tag: str(), all: arr(str()) }), nul()]),
  },
  methods: {
    turnOn: method(PushAddress),
    turnOff: method(obj({})),
    setComputer: method(obj({ on: bool() })),
    setSound: method(obj({ sound: str({ max: 50 }) })),
    setTagSound: method(obj({ sound: str({ max: 50 }) })),
    test: method(obj({})),
  },
});

export const Looking = personTags.remote(
  "looking",
  { version: 1, params: { workspace: WorkspaceId }, hostAddress: () => Server(), admission: obj({}), state: {} },
  { linger: false },
);

const RunEnded = { conversation: ConversationKey, how: oneOf("done", "failed", "stopped"), text: str(), asked: opt(PersonId) };
export const SessionRunEnded = obj({ session: SessionId, ...RunEnded });

export const Bells = personTags.local("bells", {
  version: 1,
  params: {},
  members: {
    all: map(map(bool())),
    press: method(obj({ session: SessionId, person: PersonId, on: bool() })),
    clear: method(obj({ session: SessionId })),
    ended: method(SessionRunEnded),
    forget: method(obj({ persons: arr(PersonId) })),
  },
});

export const Bell = personTags.remote("bell", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({ person: PersonId }),
  state: { pressed: union([bool(), nul()]) },
  methods: { press: method(obj({ on: bool() })) },
});

export const RunFeed = personTags.remote("runs", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({ session: SessionId }),
  methods: { ended: method(obj(RunEnded)) },
});
