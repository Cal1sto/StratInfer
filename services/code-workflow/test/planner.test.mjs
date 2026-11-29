import test from "node:test";
import assert from "node:assert/strict";
import { createWorkflow } from "../index.mjs";
import { compileDraft, createPlanner } from "../planner.mjs";

const model = "local-qwen";
const reply = (value, finish = "stop") => Response.json({
  choices: [{ message: { content: JSON.stringify(value) }, finish_reason: finish }],
  usage: { prompt_tokens: 120, completion_tokens: 24 },
});

test("natural-language planning sends shape, never binding values; cached plans are rebound", async () => {
  const requests = [], runtime = createWorkflow();
  const compiler = createPlanner({ runtime, model, cacheEntries: 6, fetcher: async (url, options) => {
    requests.push({ url, body: JSON.parse(options.body) });
    return reply({ r: "csv.summary", a: { text: { "@": "input.csv" }, field: "score" } });
  } });
  const original = { csv: "score\n2\n8\n22.992345" };
  const next = { csv: "score\n12\n24" };
  const first = await compiler.plan("Summarize CSV score.", { input: original });
  const second = await compiler.plan("Summarize CSV score.", { input: next });
  assert.equal(requests.length, 1);
  assert(!JSON.stringify(requests).includes("22.992345"));
  assert.equal(requests[0].body.strata_mcp, false);
  assert.equal(first.cached, false);
  assert.deepEqual(first.usage, { prompt: 120, completion: 24, observed: true });
  assert.equal(second.cached, true);
  assert.deepEqual(second.usage, { prompt: 0, completion: 0, observed: true });
  assert.equal((await compiler.run(second.prepared, next)).result.mean, 18);
});

test("the compiler accepts one repair, no shell, no extra fields and no forward references", async () => {
  let attempts = 0;
  const runtime = createWorkflow();
  const compiler = createPlanner({ runtime, model, fetcher: async () => reply(++attempts === 1
    ? { s: [["shell.run", { command: "test" }]] }
    : { s: [["math.compute", { left: { "@": "input.a" }, right: 2, operator: "add" }]] }) });
  const input = { a: 5 };
  const { prepared, usage } = await compiler.plan("Add two", { input });
  assert.equal(attempts, 2);
  assert.equal(usage.completion, 48);
  assert.equal((await compiler.run(prepared, input)).result, 7);
  assert.throws(() => compileDraft({ s: [["text.measure", { text: { "@": "2" } }]] }, { runtime }), /forward reference/);
  assert.throws(() => compileDraft({ s: [["text.measure", { text: { "@": "input.missing" } }]] }, { runtime }), /does not exist/);
  assert.throws(() => compileDraft({ s: [["text.measure", { text: "" }]], cwd: ".." }, { runtime }), /Unexpected/);
  assert.throws(() => createPlanner({ runtime, model, baseUrl: "https://example.com/" }), /local HTTP/);
});

test("an authored schedule is validated and cannot execute through immediate run", async () => {
  const runtime = createWorkflow();
  const compiler = createPlanner({ runtime, model, fetcher: async () => reply({
    s: [["logic.compare", { left: { "@": "input.score" }, right: 90, operator: "gte" }], ["time.wait", { milliseconds: 1 }, { "@": "1" }]],
    schedule: { id: "quality", at: "2030-01-01T00:00:00Z", everyMs: 60_000 },
  }) });
  const input = { score: 99 };
  const { prepared } = await compiler.plan("Check score every minute", { input });
  assert.throws(() => compiler.run(prepared, input), { code: "SCHEDULE_REVIEW_REQUIRED" });
  const config = compiler.schedule(prepared, input);
  assert.equal(config.schedules[0].everyMs, 60_000);
  assert.deepEqual(config.schedules[0].plan.steps[1].when, { $ref: "s1" });
});

test("unsupported responses fail closed without making a second model request", async () => {
  let calls = 0;
  const compiler = createPlanner({ runtime: createWorkflow(), model, fetcher: async () => {
    calls++;
    return reply({ unsupported: "Network operations are not installed" });
  } });
  await assert.rejects(() => compiler.plan("Open a remote service"), { code: "UNSUPPORTED", attempts: 1 });
  assert.equal(calls, 1);
});

test("a cached schedule binds its date and identity to each request without reusing a prior entry", async () => {
  const runtime = createWorkflow();
  const compiler = createPlanner({ runtime, model, cacheEntries: 4, fetcher: async () => reply({
    s: [["text.measure", { text: { "@": "input.note" } }]],
    schedule: { id: { "@": "input.id" }, at: { "@": "input.at" }, everyMs: 60_000 },
  }) });
  const first = { id: "first", at: "2030-01-01T00:00:00Z", note: "one" };
  const second = { ...first, id: "second", at: "2030-01-02T00:00:00Z", note: "two" };
  await compiler.plan("Schedule the daily check", { input: first });
  const result = await compiler.plan("Schedule the daily check", { input: second });
  assert.equal(result.cached, true);
  const [job] = compiler.schedule(result.prepared, second).schedules;
  assert.equal(job.id, second.id);
  assert.equal(job.at, second.at);
  assert.equal(job.input.note, second.note);
});

test("named recipes can project their result directly without leaking intermediate fields", async () => {
  const runtime = createWorkflow();
  const compiler = createPlanner({ runtime, model, fetcher: async () => reply({
    r: "csv.summary", a: { text: { "@": "input.sheet" }, field: "score" },
    o: { midpoint: { "@": "1.median" }, samples: { "@": "1.count" } },
  }) });
  const input = { sheet: "score\n2\n10" };
  const result = await compiler.plan("Return the median and count", { input });
  assert.deepEqual((await compiler.run(result.prepared, input)).result, { midpoint: 6, samples: 2 });
});
