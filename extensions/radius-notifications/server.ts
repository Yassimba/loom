import { defineFacet } from "@earendil-works/pi-roam/v1";
import { PageHeadScripts } from "@earendil-works/pi-roam/v1/server";
import { SIGNED_OUT_SCRIPT } from "./sign-in.ts";

export default defineFacet((_host, self) => {
  self.contribute(PageHeadScripts, { source: SIGNED_OUT_SCRIPT, when: "signedOut" });
});
