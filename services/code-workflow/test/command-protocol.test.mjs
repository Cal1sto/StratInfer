import assert from "node:assert/strict";
import test from "node:test";
import { namedReferenceProjection, parseModelCommand, plannerCommand, toolEvidence } from "../command-protocol.mjs";

const catalog = [{ id: "files.read_json", args: { path: { type: "string" } } },
  { id: "research.shortlist_file", args: { path: { type: "string" }, doiOnly: { type: "boolean" } } },
  { id: "files.write_text", args: { path: { type: "string" } } }];
const reference = { "@": "input.path" };
const call = '<tool_call>\n<function=files.read_json>\n<parameter=path>\n{"@":"input.path"}\n</parameter>\n</function>\n</tool_call>';

test("bare, fenced and native model commands normalize to one canonical read-only action", () => {
  const expected = { tool: "files.read_json", args: { path: reference } };
  assert.deepEqual(parseModelCommand(JSON.stringify(expected), { catalog }), { command: expected, format: "json" });
  assert.deepEqual(parseModelCommand("```json\n" + JSON.stringify(expected) + "\n```", { catalog }), { command: expected, format: "fenced_json" });
  assert.deepEqual(parseModelCommand(call, { catalog }), { command: expected, format: "native_tool" });
  const spelling = '<tool_call>{"name":"files.read_json","arguments":{"path":{"@":"input.path"}}}</tool_call>';
  assert.deepEqual(parseModelCommand(spelling, { catalog }).command, expected);
  assert.deepEqual(plannerCommand(expected), { s: [["files.read_json", { path: reference }]] });
});

test("ambiguous, unknown, duplicate, destructive and malformed model commands never dispatch", () => {
  const ambiguous = ["Explanation\n" + call, call + call, '{"r":"first","\\u0072":"second"}', '{"r":{"constructor":42}}',
    '{"r":"\\ud800"}', call.replace("files.read_json", "files.write_text"), call.replace("files.read_json", "shell.run"),
    call.replace("parameter=path", "parameter=tmp"), "[".repeat(34) + "{}" + "]".repeat(34)];
  for (const source of ambiguous) assert.throws(() => parseModelCommand(source, { catalog }), { code: "INVALID_MODEL_COMMAND" });
  const badType = '<tool_call><function=research.shortlist_file><parameter=doiOnly>yes</parameter></function></tool_call>';
  assert.throws(() => parseModelCommand(badType, { catalog }), { code: "INVALID_MODEL_COMMAND" });
});

test("benchmark structured results must cite tool handles instead of guessing literals", () => {
  assert.equal(toolEvidence({ "@": "1" }, ["count"]), true);
  assert.equal(toolEvidence({ count: { "@": "2.count" } }, ["count"]), true);
  assert.equal(toolEvidence({ count: 6 }, ["count"]), false);
  assert.equal(toolEvidence({ count: { "@": "input.default" } }, ["count"]), false);
  assert.equal(toolEvidence({ count: { "@": "2.count", extra: "ambiguity" } }, ["count"]), false);
});

test("only same-name, single-field tool projections can gain a missing object wrapper", () => {
  const ids = { "@": "1.ids" };
  assert.deepEqual(namedReferenceProjection(ids, { ids: "array" }), { ids });
  assert.equal(namedReferenceProjection(ids, { strictIds: "array" }), ids);
  assert.equal(namedReferenceProjection(ids, { ids: "array", eligible: "integer" }), ids);
  const input = { "@": "input.ids" };
  assert.equal(namedReferenceProjection(input, { ids: "array" }), input);
});

test("escaped nested JSON stays lossless while transformed duplicate keys are rejected", () => {
  const samples = ["\"quoted\"", "{objects} [arrays]", "a\\b\nc", "math: 1e-8", "é漢🧪", "<tool_call>text</tool_call>"];
  for (const [index, label] of samples.entries()) {
    const command = { tool: "data.json", args: { text: JSON.stringify({ label, item: [null, true, index + 0.125] }) } };
    assert.deepEqual(parseModelCommand(JSON.stringify(command)).command, command);
    const repeated = '{"tool":"data.json","args":{"details":{"key":' + JSON.stringify(label) + ',"\\u006bey":null}}}';
    assert.throws(() => parseModelCommand(repeated), /Duplicate or reserved/);
  }
  assert.throws(() => parseModelCommand('{"a":"' + "x".repeat(16_384) + '"}'), /too large/);
});
