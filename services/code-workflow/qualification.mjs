import assert from "node:assert/strict";
import { mkdtempDisposable, open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs, isDeepStrictEqual } from "node:util";
import { performance } from "node:perf_hooks";
import { createWorkflow } from "./index.mjs";
import { compileDraft, createPlanner } from "./planner.mjs";
import { corpus } from "./qualification-corpus.mjs";
import { createScheduler } from "./scheduler.mjs";

const { values } = parseArgs({ options: {
  output: { type: "string" }, wire: { type: "string" },
  endpoint: { type: "string", default: "http://127.0.0.1:11441" },
  model: { type: "string", default: "qwen3.8-flash-next-iq3_s" },
  lanes: { type: "string", default: "8" }, cache: { type: "string", default: "128" },
  limit: { type: "string", default: "1000" }, family: { type: "string", multiple: true },
} });
const lanes = Number(values.lanes), count = Number(values.limit);
assert(values.output && Number.isInteger(lanes) && lanes >= 1 && lanes <= 16 &&
  Number.isInteger(count) && count >= 1 && count <= 1000, "Usage: --output new-file.jsonl [--wire new-token-fixture.jsonl --lanes 8 --cache 128 --limit 1000]");
const bytes = parts => parts.reduce((total, part) => total + Buffer.byteLength(part), 0);

await using work = await mkdtempDisposable(join(tmpdir(), "stratinfer-qualification-"));
const runtime = createWorkflow({ workspace: work.path, outputBytes: 64 * 1024 });
const compiler = createPlanner({ runtime, model: values.model, baseUrl: values.endpoint, cacheEntries: Number(values.cache), timeoutMs: 240_000 });
const full = await corpus(work.path);
assert.equal(full.length, 1000);
const tasks = full.filter(item => !values.family?.length || values.family.includes(item.family)).slice(0, count);
assert(tasks.length > 0, "No qualification cases selected");
await using log = await open(values.output, "wx");
await using wire = values.wire ? await open(values.wire, "wx") : undefined;
const header = {
  type: "start", requested: tasks.length, corpus: "workflow-1000-v1", model: values.model, lanes, cache: Number(values.cache),
  promptFingerprint: compiler.promptFingerprint,
};
await log.writeFile(JSON.stringify(header) + "\n");

function substitute(value, outputs) {
  if (Array.isArray(value)) return value.map(item => substitute(item, outputs));
  if (!value || typeof value !== "object") return value;
  if (Object.hasOwn(value, "$ref")) {
    const [root, ...path] = value.$ref.split(".");
    return path.reduce((current, key) => current[key], outputs.get(root));
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, substitute(item, outputs)]));
}

async function legacy(reference, data) {
  const started = performance.now();
  const parts = [];
  const outputs = new Map([["input", data]]);
  let fired = 0;
  for (const step of reference.plan.steps) {
    if (step.when !== undefined && !substitute(step.when, outputs)) { outputs.set(step.id, null); continue; }
    const args = substitute(step.args, outputs);
    const payload = { version: 1, steps: [{ id: "result", op: step.op, args,
      ...(step.afterMs === undefined ? {} : { afterMs: substitute(step.afterMs, outputs) }) }] };
    const outcome = await runtime.run(payload);
    outputs.set(step.id, outcome.result);
    parts.push(JSON.stringify({ tool: step.op, args }), JSON.stringify(outcome));
    fired++;
  }
  const result = reference.plan.return === undefined ? outputs.get(reference.plan.steps.at(-1).id) : substitute(reference.plan.return, outputs);
  return { result, parts, fired, ms: performance.now() - started };
}

async function actual(prepared, input, expected) {
  if (Boolean(prepared.schedule) !== Boolean(expected.schedule)) throw Error("Wrong workflow mode");
  if (!prepared.schedule) return compiler.run(prepared, input);
  const picked = compiler.schedule(prepared, input);
  const slot = picked.schedules[0];
  assert.equal(slot.id, expected.schedule.id, "Schedule ID differs");
  assert.equal(Date.parse(slot.at), Date.parse(expected.schedule.at), "Schedule date differs");
  assert.equal(slot.everyMs, expected.schedule.everyMs, "Schedule interval differs");
  assert.equal(slot.until, expected.schedule.until, "Schedule window differs");
  const scheduledAt = Date.parse(slot.at);
  const scheduler = createScheduler({ workflow: runtime, config: picked, clock: () => scheduledAt });
  try {
    assert.deepEqual(await scheduler.tick({ at: scheduledAt - 1 }), []);
    const [first] = await scheduler.tick();
    assert(first?.status === "completed", "Schedule did not complete");
    assert.deepEqual(await scheduler.tick(), [], "Duplicate scheduled execution");
    if (slot.everyMs) {
      const [next] = await scheduler.tick({ at: scheduledAt + slot.everyMs });
      assert.equal(next?.status, "completed", "Recurring schedule did not fire");
      assert.deepEqual(next.result, first.result);
    }
    return { ok: true, result: first.result };
  } finally { await scheduler.close(); }
}

async function evaluate(task) {
  const reference = compileDraft(task.draft, { runtime, input: task.input });
  const baseline = await legacy(reference, task.input);
  let planned, result;
  let stage = "planning", executionMs;
  try {
    planned = await compiler.plan(task.request, { input: task.input });
    stage = "running";
    const steps = planned.prepared.plan?.steps ?? [];
    if (task.family === "timed-gate" && !(steps.some(step => step.when !== undefined) &&
        steps.some(step => step.afterMs !== undefined || step.op === "time.wait"))) throw Error("Missing requested condition or timer");
    if (task.family === "and-with-delay" && !steps.some(step => step.afterMs !== undefined || step.op === "time.wait")) throw Error("Missing requested timer");
    const started = performance.now();
    const expected = { ...reference, schedule: reference.schedule ? compiler.schedule(reference, task.input).schedules[0] : undefined };
    result = await actual(planned.prepared, task.input, expected);
    executionMs = performance.now() - started;
    stage = "comparison";
    if (!isDeepStrictEqual(result.result, baseline.result)) throw Error("Result differs from reference");
    stage = "passed";
  } catch (error) {
    return { record: { id: task.id, family: task.family, language: task.language, ok: false, stage, error: String(error.code ?? error.message).slice(0, 100), detail: String(error.message).slice(0, 160),
      attempts: planned?.attempts ?? error.attempts ?? 0, cached: planned?.cached ?? false, usage: planned?.usage ?? error.usage ?? null,
      planMs: planned?.planMs ?? error.planMs ?? null, executionMs: executionMs ?? null,
      operations: planned?.prepared?.plan?.steps?.map(step => step.op) ?? [], legacyCalls: baseline.fired },
    };
  }
  const workflowParts = [JSON.stringify(result)];
  return { record: { id: task.id, family: task.family, language: task.language, ok: stage === "passed",
    attempts: planned.attempts, cached: planned.cached, usage: planned.usage, planMs: planned.planMs, executionMs,
    legacyCalls: baseline.fired, legacyMs: baseline.ms, legacyBytes: bytes(baseline.parts), workflowBytes: bytes(workflowParts) },
  tokenFixture: { id: task.id, legacy: baseline.parts, workflow: workflowParts } };
}

const started = performance.now();
let next = 0, seen = 0, passed = 0;
let writes = Promise.resolve();
await Promise.all(Array.from({ length: lanes }, async () => {
  while (next < tasks.length) {
    const task = tasks[next++];
    const outcome = await evaluate(task);
    const ordinal = ++seen;
    if (outcome.record.ok) passed++;
    writes = writes.then(async () => {
      await log.writeFile(JSON.stringify(outcome.record) + "\n");
      if (wire && outcome.tokenFixture) await wire.writeFile(JSON.stringify(outcome.tokenFixture) + "\n");
    });
    await writes;
    if (ordinal % 25 === 0 || ordinal === tasks.length) process.stderr.write(`cases=${ordinal}/${tasks.length} exact=${passed}\n`);
  }
}));
const footer = { type: "finish", seen, passed, seconds: (performance.now() - started) / 1000 };
await log.writeFile(JSON.stringify(footer) + "\n");
console.log(JSON.stringify(footer));
