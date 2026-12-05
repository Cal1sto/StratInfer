import assert from "node:assert/strict";
import { mkdtempDisposable, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { writeFixtures, workflows } from "../examples/reference-fixtures.mjs";
import { buildReference, renderMarkdown } from "../examples/reference.mjs";
import { createWorkflow } from "../index.mjs";
import { compileDraft, createPlanner } from "../planner.mjs";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("the published reference matches the live registry and every snippet runs", async () => {
  const reference = await buildReference();
  assert.deepEqual(JSON.parse(await read("../examples/reference.json")), reference);
  assert.ok((await read("../../../docs/code-workflow-reference.md")).replaceAll("\r\n", "\n") === renderMarkdown(reference), "Regenerate the Markdown reference");
  assert.equal(reference.entries.find(entry => entry.access === "host-write-opt-in").draft, undefined);
});

test("documented workflows respect alternate branches, digest and scale policies", async () => {
  await using temporary = await mkdtempDisposable(join(tmpdir(), "workflow-doc-tests-"));
  await writeFixtures(temporary.path);
  const runtime = createWorkflow({ workspace: temporary.path });
  const find = id => structuredClone(workflows.find(entry => entry.id === id).request);

  const security = find("security.deadline_gate");
  security.plan.steps[0].args.asOf = "2099-01-02";
  security.trace = true;
  const report = await runtime.dispatch(security);
  assert.deepEqual(report.result, { escalate: false, pending: 2, report: null });
  assert.deepEqual(report.trace.at(-1), { id: "report", skipped: true });

  const coding = find("coding.inspect_verified_source");
  coding.input.sha256 = "0".repeat(64);
  await assert.rejects(() => runtime.dispatch(coding), /Approved source digest did not match/);

  const calculation = find("calculation.verify_ratio");
  calculation.input.scale = 1;
  await assert.rejects(() => runtime.dispatch(calculation), { code: "POLICY_CONFLICT", step: "ratio" });
});

test("Qwen guide drafts compile and run without a model server", async () => {
  await using temporary = await mkdtempDisposable(join(tmpdir(), "workflow-guide-tests-"));
  await writeFixtures(temporary.path);
  const runtime = createWorkflow({ workspace: temporary.path });
  const planner = createPlanner({ runtime, model: "documentation-only", requireEvidence: true });
  const guide = await read("../../../docs/code-workflow-qwen-guide.md");
  const drafts = [...guide.matchAll(/^\x60{3}json\r?\n([\s\S]*?)\r?\n\x60{3}$/gm)].map(match => JSON.parse(match[1]));
  assert.equal(drafts.length, 4);

  const fingerprintInput = { path: "README.md" };
  const fingerprint = compileDraft(drafts[0], { runtime, input: fingerprintInput, resultShape: { bytes: "integer", sha256: "string" }, requireEvidence: true });
  assert.deepEqual((await planner.run(fingerprint, fingerprintInput)).result, { bytes: 91, sha256: "1c473a0c3dd67cba42afd312f77fe2142d08659b4b4c6b1ad19a1ea379b49f18" });

  const screeningInput = { path: "studies.json", doiOnly: false };
  const screening = compileDraft(drafts[1], { runtime, input: screeningInput, resultShape: { ids: "array" }, requireEvidence: true });
  assert.deepEqual((await planner.run(screening, screeningInput)).result, { ids: ["A", "B"] });

  const mathInput = { left: 5, right: 3, minimum: 8 };
  const math = compileDraft(drafts[2], { runtime, input: mathInput, resultShape: { sum: "number", passed: "boolean" }, requireEvidence: true });
  assert.deepEqual((await planner.run(math, mathInput)).result, { sum: 8, passed: true });

  const scheduleInput = { path: "README.md", at: "2030-01-01T08:00:00Z" };
  const schedule = compileDraft(drafts[3], { runtime, input: scheduleInput });
  assert.throws(() => planner.run(schedule, scheduleInput), { code: "SCHEDULE_REVIEW_REQUIRED" });
  assert.deepEqual(planner.schedule(schedule, scheduleInput), { version: 1, schedules: [
    { id: "daily-docs-review", at: scheduleInput.at, everyMs: 86400000, recipe: "docs.review", input: { path: "README.md" } },
  ] });
});
