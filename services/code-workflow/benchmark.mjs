import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { createWorkflow } from "./index.mjs";

const runtime = createWorkflow();
const rowCount = 200;
const input = { text: "name,score,category\n" + Array.from({ length: rowCount }, (_, index) => `sample-${index},${index % 97},group-${index % 9}`).join("\n"), field: "score" };
const bytes = value => Buffer.byteLength(JSON.stringify(value));
const recipeRequest = { action: "recipe", name: "csv.summary", input };
const split = async () => {
  let traffic = 0;
  const call = async (op, args) => {
    const request = { action: "run", plan: { version: 1, steps: [{ id: "value", op, args }] } };
    const response = await runtime.dispatch(request);
    traffic += bytes(request) + bytes(response);
    return response.result;
  };
  const table = await call("data.csv", { text: input.text });
  const column = await call("data.column", { rows: table.rows, field: input.field, numeric: true });
  const result = await call("stats.describe", { values: column });
  return { result, traffic };
};
const combined = async () => {
  const response = await runtime.dispatch(recipeRequest);
  return { result: response.result, traffic: bytes(recipeRequest) + bytes(response) };
};
const baseline = await split(), workflow = await combined();
assert.deepEqual(baseline.result, workflow.result);
const sample = async run => {
  const readings = [];
  for (let iteration = 0; iteration < 100; iteration++) {
    const start = performance.now();
    await run();
    readings.push(performance.now() - start);
  }
  return Number(readings.sort((left, right) => left - right)[50].toFixed(3));
};
console.log(JSON.stringify({
  rows: rowCount, identicalResult: true,
  separate: { calls: 3, agentVisibleJsonBytes: baseline.traffic, medianJsMs: await sample(split) },
  workflow: { calls: 1, agentVisibleJsonBytes: workflow.traffic, medianJsMs: await sample(combined) },
  reductionPercent: Number((100 * (1 - workflow.traffic / baseline.traffic)).toFixed(2)),
  scope: "In-process fixture; no model tokens, network, MCP or GPU timings measured",
}, null, 2));
