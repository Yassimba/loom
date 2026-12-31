// What Pi's host bridge takes from Radius: its address for links, and the room its controls leave in the title bar.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { LinkBase } from "@earendil-works/pi-roam/v1/web";
import { HostKeepsSignIn, HostPhoneRail } from "@earendil-works/pi-roam/v1/web/chrome";

const phone = innerWidth < 768;
const area = phone ? { x: 200, width: innerWidth - 248, height: 48 } : { x: 208, width: innerWidth - 256, height: 44 };

export default defineFacet((_host, self) => {
  const { style } = document.documentElement;
  style.setProperty("--titlebar-area-x", `${area.x}px`);
  style.setProperty("--titlebar-area-y", "0px");
  style.setProperty("--titlebar-area-width", `${area.width}px`);
  style.setProperty("--titlebar-area-height", `${area.height}px`);
  for (const side of ["top", "right", "bottom", "left"]) style.setProperty(`--safe-area-inset-${side}`, "0px");
  self.contribute(LinkBase, "https://radius.example/pi/org/device");
  self.contribute(HostKeepsSignIn, true);
  self.contribute(HostPhoneRail, phone ? 48 : null);
});
