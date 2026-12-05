import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { createWorkflow } from "../index.mjs";
import { createPlanner } from "../planner.mjs";
import { resultShape } from "./qualification.mjs";

const domains = ["agent", "research", "analysis", "calculation", "os", "security", "coding"];
const modes = ["full", "compact"];
const { values } = parseArgs({ options: {
  corpus: { type: "string" }, output: { type: "string" }, endpoint: { type: "string", default: "http://127.0.0.1:11441" },
  model: { type: "string", default: "qwen3.8-flash-next-iq3_s" }, "per-domain": { type: "string", default: "3" },
} });
const count = Number(values["per-domain"]);
assert(values.corpus && values.output && Number.isInteger(count) && count >= 1 && count <= 12, "Invalid probe inputs");
const runtime = createWorkflow();
const payloads = new Map(), planners = {};
const seal = "METER_ONLY_REQUEST_CAPTURED";
for (const mode of modes) {
  planners[mode] = createPlanner({ runtime, model: values.model, baseUrl: values.endpoint, catalogStyle: mode, requireEvidence: true,
    fetcher: async (url, options) => {
      payloads.set(mode, { url, body: JSON.parse(options.body) });
      throw Error(seal);
    } });
}

const work = [];
for (const role of domains) {
  const items = (await readFile(join(values.corpus, role, "manifest.jsonl"), "utf8")).trimEnd().split(/\r?\n/).map(line => JSON.parse(line));
  const families = new Set(), selected = [];
  for (const item of items) {
    if (families.has(item.family)) continue;
    families.add(item.family);
    selected.push(item);
    if (selected.length >= count) break;
  }
  for (const item of items) {
    if (selected.length >= count) break;
    if (!selected.includes(item)) selected.push(item);
  }
  assert.equal(selected.length, count);
  for (const item of selected) {
    const pair = {};
    for (const mode of modes) {
      await assert.rejects(() => planners[mode].plan(item.request,
        { input: item.input, resultShape: resultShape(item.family), attemptLimit: 1 }), { message: seal });
      pair[mode] = payloads.get(mode);
    }
    assert.deepEqual(pair.full.body.messages.slice(1), pair.compact.body.messages.slice(1), "Task or data contract changed");
    work.push({ role, id: item.id, family: item.family, pair });
  }
}

const metric = async ({ url, body }) => {
  const reply = await fetch(url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(90_000),
    headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, max_tokens: 1 }) });
  assert(reply.ok, "Metering endpoint HTTP " + reply.status);
  const response = await reply.json();
  assert(Number.isSafeInteger(response.usage?.prompt_tokens) && response.usage.prompt_tokens > 0, "Missing server prompt token usage");
  return response.usage.prompt_tokens;
};
let queue = 0;
const observations = [];
await Promise.all(Array.from({ length: 4 }, async () => {
  while (queue < work.length) {
    const { role, id, family, pair } = work[queue++];
    const full = await metric(pair.full), compact = await metric(pair.compact);
    observations.push({ role, id, family, full, compact, saved: full - compact });
  }
}));
observations.sort((left, right) => left.role.localeCompare(right.role) || left.id.localeCompare(right.id));
const full = observations.reduce((sum, item) => sum + item.full, 0), compact = observations.reduce((sum, item) => sum + item.compact, 0);
const report = { schema: "code-workflow-catalog-meter-v1", method: "actual prompt_tokens from one-token local Qwen API requests; no quality inference",
  model: values.model, styles: Object.fromEntries(modes.map(mode => [mode, {
    systemBytes: planners[mode].promptSize, systemSha256: planners[mode].promptFingerprint }])),
  pairs: observations.length, fullInput: full, compactInput: compact, savedInput: full - compact, savedPercent: 100 * (full - compact) / full, observations };
await writeFile(values.output, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
console.log(JSON.stringify({ pairs: report.pairs, fullInput: full, compactInput: compact, savedInput: report.savedInput, savedPercent: report.savedPercent }));
