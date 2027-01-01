import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";
import { emptyFrame } from "./frame.ts";
import { FRAME_PATH } from "./frame-path.ts";
import { projections } from "./plugin.ts";

export default defineFacet((host) => {
  contribute(host, projections.id("frame"), (self) =>
    self.contribute(Http, {
      csp: { "frame-src": ["'self'"] },
      // Public, because a sealed frame sends no sign-in. It holds nothing.
      routes: { [`GET ${FRAME_PATH}`]: { public: true, handler: emptyFrame } },
    }),
  );
});
