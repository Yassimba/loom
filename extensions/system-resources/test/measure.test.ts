import assert from "node:assert/strict";
import { totalmem } from "node:os";
import { it } from "node:test";
import { readPrograms, readResources } from "../src/measure.ts";
import { busiest } from "../src/programs.ts";
import { toneOf } from "../src/share.ts";

it("measures the computer this test runs on", async () => {
  const [reading, again] = await Promise.all([readResources(), readResources()]);
  assert.equal(reading, again, "two pages that ask at once share one measurement");
  assert.ok(reading.cpu >= 0 && reading.cpu <= 100, `CPU ${reading.cpu}%`);
  for (const { used, total } of [reading.memory, reading.disk]) assert.ok(used > 0 && used <= total, `${used} of ${total}`);
  assert.equal(reading.memory.total, totalmem());
  assert.ok(reading.swapUsed >= 0);
  if (reading.network) assert.ok(reading.network.down >= 0 && reading.network.up >= 0);
});

it("finds the programs that run on this computer", async () => {
  const programs = await readPrograms();
  assert.ok(programs.length > 0);
  for (const { name, cpu, memory } of programs) {
    assert.notEqual(name, "");
    assert.ok(cpu >= 0 && cpu <= 100, `${name} takes ${cpu}% of the computer`);
    assert.ok(memory >= 0);
  }
});

const MEMORY = 1024 ** 3;
const running = (pid: number, name: string, cpu: number, megabytes = 1) => ({ pid, name, cpu, memRss: megabytes * 1024 });

it("adds up the processes of a program, and ranks what is heavy on either the processor or the memory", () => {
  const programs = busiest(
    [running(1, "quiet", 1), running(2, "Browser", 10, 300), running(3, "Browser Helper (Renderer)", 10, 300), running(4, "compiler", 40)],
    {
      platform: "linux",
      cores: 4,
      memory: MEMORY,
    },
  );
  assert.deepEqual(
    programs.map(({ name, cpu }) => [name, cpu]),
    [
      ["Browser", 20],
      ["compiler", 40],
      ["quiet", 1],
    ],
  );
});

it("counts a share of the whole computer on macOS too, and leaves out the idle time of Windows", () => {
  const [mac] = busiest([running(9, "compiler", 200)], { platform: "darwin", cores: 8, memory: MEMORY });
  assert.equal(mac?.cpu, 25);
  const windows = busiest([running(0, "System Idle Process", 90), running(9, "compiler", 5)], { platform: "win32", cores: 8, memory: MEMORY });
  assert.deepEqual(
    windows.map(({ name }) => name),
    ["compiler"],
  );
});

it("warns before something is full", () => {
  assert.deepEqual([84, 85, 95].map(toneOf), ["neutral", "warning", "reached"]);
});
