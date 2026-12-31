import { nullable } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";
import { BoardId } from "./contract.ts";
import { whiteboard } from "./plugin.ts";

export const LastBoard = plugin(whiteboard.name).pageSlot<BoardId | null>("last", {
  initial: null,
  stored: { version: 1, schema: nullable(BoardId) },
});
