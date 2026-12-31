import assert from "node:assert/strict";
import { totalmem } from "node:os";
import { it } from "node:test";
import { readPrograms, readResources } from "../src/measure.ts";
import { busiest } from "../src/programs.ts";
import { toneOf } from "../src/share.ts";

it("measures the computer this test runs on", async () => {
  const [reading, again] = await Promise.all([readResources(true), readResources(false)]);
  assert.deepEqual([reading.at, reading.memory, reading.network], [again.at, again.memory, again.network], "two pages that ask at once share one measurement");
  assert.ok(reading.cpu >= 0 && reading.cpu <= 100, `CPU ${reading.cpu}%`);
  for (const { used, total } of [reading.memory, reading.disk]) assert.ok(used > 0 && used <= total, `${used} of ${total}`);
  assert.equal(reading.memory.total, totalmem());
  if (reading.network) assert.ok(reading.network.down >= 0 && reading.network.up >= 0);
});

it("finds the programs that run on this computer", async () => {
  const { cpu, memory } = await readPrograms();
  assert.ok(cpu.length > 0 && memory.length > 0);
  for (const { name, used } of cpu) assert.ok(name !== "" && used >= 0 && used <= 100, `${name} takes ${used}% of the computer`);
  for (const { name, used } of memory) assert.ok(name !== "" && used > 0 && used <= totalmem(), `${name} takes ${used} bytes`);
});

const running = (pid: number, name: string, cpu: number, kilobytes = 1) => ({ pid, name, cpu, memRss: kilobytes });

it("adds up the processes of a program, and gives the three that take the most of the processor and of the memory", () => {
  const processes = [
    running(1, "quiet", 1, 4),
    running(2, "Browser", 10, 300),
    running(3, "Browser Helper (Renderer)", 10, 300),
    running(4, "compiler", 40, 2),
    running(5, "com.apple.backup", 5, 8),
  ];
  assert.deepEqual(busiest(processes, { platform: "linux", cores: 4 }), {
    cpu: [
      { name: "compiler", used: 40 },
      { name: "Browser", used: 20 },
      { name: "backup", used: 5 },
    ],
    memory: [
      { name: "Browser", used: 600 * 1024 },
      { name: "backup", used: 8 * 1024 },
      { name: "quiet", used: 4 * 1024 },
    ],
  });
});

it("counts a share of the whole computer on macOS too, and leaves out the idle time of Windows", () => {
  const mac = busiest([running(9, "compiler", 200)], { platform: "darwin", cores: 8 });
  assert.deepEqual(mac.cpu, [{ name: "compiler", used: 25 }]);
  const windows = busiest([running(0, "System Idle Process", 90), running(9, "compiler.exe", 5)], { platform: "win32", cores: 8 });
  assert.deepEqual(windows.cpu, [{ name: "compiler", used: 5 }]);
});

it("warns before something is full", () => {
  assert.deepEqual([84, 85, 95].map(toneOf), ["neutral", "warning", "reached"]);
});
