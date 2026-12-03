import assert from "node:assert/strict";
import test from "node:test";
import { inspectionWindow, referenceSummary } from "../real-benchmark/tool-feedback.mjs";
import { selectResultFields } from "../result-contract.mjs";

test("tool feedback exposes reference types, not raw records", () => {
  const data = { records: [{ doi: "secret-example" }], limit: 3, enabled: true, description: "𐐷".repeat(150), "a.b": "not addressable" };
  assert.deepEqual(referenceSummary(data), { records: { type: "array", length: 1 }, limit: "integer", enabled: "boolean",
    description: { type: "string", length: 300 } });
  const sample = inspectionWindow("🧪".repeat(322), 1);
  assert.equal(Array.from(sample.items).length, 320);
  assert(sample.items.isWellFormed());
  assert.deepEqual(inspectionWindow([1, 2, 3, 4, 5], 2), { items: [3, 4, 5], offset: 2, total: 5 });
  assert.throws(() => inspectionWindow([], -1), /nonnegative integer/);
  assert.match(inspectionWindow([{ text: "private example".repeat(200) }]).note, /narrower/);
});

test("named output projection never aliases or coerces values", () => {
  const shape = { ids: "array", eligible: "integer" };
  assert.deepEqual(selectResultFields(shape, { ids: [], eligible: 0, hidden: 1 }), { ids: [], eligible: 0 });
  assert.throws(() => selectResultFields(shape, { ids: [], eligible: false }), /must be integer/);
  assert.throws(() => selectResultFields(shape, { items: [], eligible: 1 }), /missing: ids/);
});
