import assert from "node:assert/strict";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs, isDeepStrictEqual } from "node:util";

const { values } = parseArgs({ options: { directory: { type: "string" } } });
assert(values.directory, "Supply --directory with the isolated arm receipts");
const arms = ["workflow", "mcp", "sequential"];
const jsonl = async file => (await readFile(join(values.directory, file), "utf8")).trimEnd().split(/\r?\n/).map(line => JSON.parse(line));
const selected = [], energy = {}, files = await readdir(values.directory);
let common, caseIds;
for (const arm of arms) {
  const rows = await jsonl(arm + ".jsonl");
  const header = rows.shift(), footer = rows.pop();
  assert.equal(header.type, "start");
  assert(["artifact-paired-v5", "artifact-paired-v6", "artifact-paired-v7", "artifact-paired-v8", "artifact-paired-v9", "artifact-paired-v10", "artifact-paired-v11", "artifact-paired-v12", "artifact-paired-v13"].includes(header.version), "Unknown comparison protocol");
  assert(header.oracleCases === header.cases && /^[a-f0-9]{64}$/.test(header.suiteFingerprint));
  assert.equal(footer.type, "finish");
  assert.equal(rows.length, header.cases);
  assert.equal(footer.outcomes, header.cases);
  assert.deepEqual(header.arms, [arm]);
  const { arms: singleArm, mcpTools, ...conditions } = header;
  if (arm === "mcp") assert(mcpTools >= 1 && mcpTools === header.oracleTools, "MCP tool inventory differs from the oracle");
  if (common) assert(isDeepStrictEqual(common, conditions), "Incomparable arm configurations");
  else common = conditions;
  const ordered = rows.toSorted((left, right) => left.id.localeCompare(right.id, "en"));
  const ids = ordered.map(({ id, family, source, referenceSteps }) => [id, family, source, referenceSteps]);
  assert(rows.every(row => row.arm === arm) && new Set(ordered.map(row => row.id)).size === rows.length);
  if (caseIds) assert.deepEqual(ids, caseIds); else caseIds = ids;
  selected.push(...rows);
  const receipts = [];
  for (const file of files.filter(name => name.startsWith(arm + "-energy-") && name.endsWith(".json"))) {
    const receipt = JSON.parse(await readFile(join(values.directory, file), "utf8"));
    assert.equal(receipt.arm, arm);
    assert([0, 75].includes(receipt.exit) && receipt.method === "NVML total GPU energy counter", "Invalid or unsuccessful energy segment");
    assert(receipt.phase.seconds > 0 && receipt.idle.seconds > 0);
    receipts.push(receipt);
  }
  receipts.sort((left, right) => left.completedBefore - right.completedBefore || left.completedAfter - right.completedAfter);
  assert(receipts.length > 0);
  let last = 0, seconds = 0;
  const devices = new Map();
  for (const receipt of receipts) {
    assert.equal(receipt.completedBefore, last, "Overlapping or missing energy segments");
    assert(receipt.completedAfter >= last && receipt.completedAfter <= rows.length);
    last = receipt.completedAfter;
    seconds += receipt.phase.seconds;
    const idle = new Map(receipt.idle.devices.map(card => [card.uuid, card.joules]));
    assert(idle.size > 0 && receipt.phase.devices.length === idle.size);
    for (const { uuid, name, joules } of receipt.phase.devices) {
      assert(idle.has(uuid) && Number.isFinite(joules) && joules >= 0);
      const estimate = idle.get(uuid) * receipt.phase.seconds / receipt.idle.seconds;
      const totals = devices.get(uuid) ?? { uuid, name, joules: 0, idleEstimateJoules: 0 };
      totals.joules += joules;
      totals.idleEstimateJoules += estimate;
      devices.set(uuid, totals);
      idle.delete(uuid);
    }
  }
  assert.equal(last, rows.length, "Not every completed case has an energy receipt");
  const cards = [...devices.values()];
  const joules = cards.reduce((total, card) => total + card.joules, 0);
  const idleEstimateJoules = cards.reduce((total, card) => total + card.idleEstimateJoules, 0);
  const exact = rows.filter(row => row.ok).length;
  energy[arm] = { attempted: rows.length, exact, segments: receipts.length, seconds, joules,
    idleEstimateJoules, joulesPerExact: exact ? joules / exact : null, wh: joules / 3600, devices: cards };
}
await writeFile(join(values.directory, "energy.json"), JSON.stringify({ method: "NVML total GPU energy counters",
  scope: "GPU boards only; no CPU, RAM, power supply or whole-machine energy",
  paired: energy }, null, 2) + "\n", { flag: "wx" });
await writeFile(join(values.directory, "paired.jsonl"), [
  { ...common, arms, mcpTools: common.oracleTools, experimentalDesign: "one arm at a time" }, ...selected,
  { type: "finish", outcomes: selected.length, sessionSeconds: Object.values(energy).reduce((total, item) => total + item.seconds, 0) },
].map(row => JSON.stringify(row)).join("\n") + "\n", { flag: "wx" });
console.log(JSON.stringify(Object.fromEntries(arms.map(arm => [arm, energy[arm].attempted]))));
