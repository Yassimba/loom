// Runs the reader beside Pi Roam's server, which would stand still while the model works. `server.ts` starts it.
import { setTimeout as sleep } from "node:timers/promises";
import { parentPort, workerData } from "node:worker_threads";
import { loadModel, SIZE } from "./model.mjs";
import { Reader } from "./reader.mjs";

const LOOK_AGAIN = 30_000;

const reader = new Reader({ ...workerData, model: await loadModel(workerData.folder), size: SIZE });
parentPort.on("message", async ({ id, question }) => {
  try {
    parentPort.postMessage({ id, found: await reader.search(question) });
  } catch (error) {
    parentPort.postMessage({ id, error: String(error) });
  }
});
parentPort.postMessage({ ready: true });
for (;;) {
  await reader.sync();
  await sleep(LOOK_AGAIN);
}
