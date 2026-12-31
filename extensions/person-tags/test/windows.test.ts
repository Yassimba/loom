import { it } from "node:test";
import { notify } from "../notifications/notify.ts";
import { soundsOn } from "../notifications/sounds.ts";

it("shows a notification on Windows, with each sound", { skip: process.platform !== "win32" }, async () => {
  for (const sound of soundsOn("win32")) await notify("Test", `-e "x" $(id) 'y' <b>&\0`, sound);
});
