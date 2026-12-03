import assert from "node:assert/strict";
import test from "node:test";
import { createWorkflow } from "../index.mjs";
import { createPrimitives, primitiveError } from "../real-benchmark/primitives.mjs";

test("paired benchmark baselines expose the same read-only operations without calling the workflow executor", async () => {
  const runtime = createWorkflow();
  const baseline = createPrimitives();
  assert.deepEqual(baseline.catalog().map(item => item.id).sort(), runtime.catalog().map(item => item.id).sort());
  const args = { values: [1, 4, 5, 6] };
  const output = await baseline.call("stats.describe", args);
  assert.deepEqual(output, await runtime.run({ version: 1, steps: [{ id: "stats", op: "stats.describe", args }] }));
  await assert.rejects(() => baseline.call("stats.describe", { ...args, wrong: true }), error => primitiveError(error).error.code === "INVALID_WORKFLOW");
  await assert.rejects(() => baseline.call("files.write_text", {}), { code: "UNKNOWN_OPERATION" });
});

test("both benchmark paths reject unpaired UTF-16 before touching the tool transport", async () => {
  const args = { text: String.fromCharCode(0xdc9d) };
  const runtime = createWorkflow();
  const baseline = createPrimitives();
  await assert.rejects(() => baseline.call("text.measure", args), { code: "INVALID_UNICODE" });
  await assert.rejects(() => runtime.run({ version: 1, steps: [{ id: "measure", op: "text.measure", args }] }), { code: "INVALID_UNICODE" });
  assert.equal((await baseline.call("text.measure", { text: "é 👋" })).result.bytes, 7);
});
