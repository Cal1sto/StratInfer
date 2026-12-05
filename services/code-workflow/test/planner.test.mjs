import test from "node:test";
import assert from "node:assert/strict";
import { createWorkflow, operation } from "../index.mjs";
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

test("checksum or object references cannot silently serve as Boolean dependencies", async () => {
  const runtime = createWorkflow();
  const input = { path: "source.txt" };
  const fingerprint = ["files.fingerprint", { path: { "@": "input.path" } }];
  const window = ["files.read", { path: { "@": "input.path" } }];
  for (const selection of ["1", "1.sha256", "1.bytes", "input.path"]) {
    assert.throws(() => compileDraft({ s: [fingerprint, [...window, { "@": selection }]] }, { runtime, input }),
      /not boolean.*already ordered/);
  }
  const accepted = compileDraft({ s: [fingerprint, [...window, null, null]] }, { runtime, input });
  assert.equal(accepted.plan.steps[1].when, undefined);
  assert.equal(accepted.plan.steps[1].afterMs, undefined);
});

test("the output contract rejects a raw excerpt under the integer word-count field", () => {
  const runtime = createWorkflow(), input = { path: "source.txt" };
  const resultShape = { words: "integer", totalLines: "integer" };
  const draft = { r: "source.window", a: { path: { "@": "input.path" }, start: 1, lines: 600 },
    o: { words: { "@": "1.excerpt" }, totalLines: { "@": "1.totalLines" } } };
  assert.throws(() => compileDraft(draft, { runtime, input, resultShape }), /field 'words' must be integer, not string/);
  assert.equal(compileDraft({ r: "source.word_count", a: { path: { "@": "input.path" }, lines: 600 } },
    { runtime, input, resultShape }).recipe, "source.word_count");
});

test("an incompatible recipe under a result contract uses the same bounded model repair", async () => {
  const requests = [], runtime = createWorkflow();
  const compiler = createPlanner({ runtime, model, fetcher: async (url, options) => {
    requests.push(JSON.parse(options.body));
    const path = { "@": "input.path" };
    return reply(requests.length === 1 ? { r: "source.review", a: { path } } :
      { r: "source.window", a: { path, start: 5, lines: 8 } });
  } });
  const resultShape = { excerpt: "string", totalLines: "integer" };
  const result = await compiler.plan("Return the requested line window", { input: { path: "nonpublic.txt" }, resultShape });
  assert.equal(result.attempts, 2);
  assert.equal(result.prepared.recipe, "source.window");
  assert.deepEqual(result.prepared.resultShape, resultShape);
  assert.match(requests[1].messages.at(-1).content, /missing: excerpt; extra: markers/);
  assert.match(requests[0].messages.at(-1).content, /"excerpt":"string"/);
  assert(!JSON.stringify(requests).includes("nonpublic.txt"));
});

test("a result from an extension with unknown output types is checked at runtime", async () => {
  const runtime = createWorkflow({ extensions: [{ id: "external.sample", description: "Return a sample", args: {}, run: () => ({ words: "sample" }) }] });
  const compiler = createPlanner({ runtime, model, fetcher: async () => reply({ s: [["external.sample", {}]] }) });
  const result = await compiler.plan("Count words", { resultShape: { words: "integer" } });
  await assert.rejects(() => compiler.run(result.prepared), { code: "INVALID_OUTPUT", message: /must be integer, not string/ });
});

test("a recipe mistaken for a primitive gets actionable feedback before a bounded repair", async () => {
  const path = { "@": "input.path" };
  const compiler = createPlanner({ runtime: createWorkflow(), model, fetcher: async (url, options) => {
    const { messages } = JSON.parse(options.body);
    if (messages.length === 2) return reply({ s: [["source.review", { path }]] });
    assert.match(messages.at(-1).content, /Recipe 'source\.review' is not an operation.*top-level recipe/);
    return reply({ r: "source.review", a: { path } });
  } });
  const result = await compiler.plan("Return source maintenance markers and total lines.", {
    input: { path: "project.js" }, resultShape: { totalLines: "integer", markers: "array" },
  });
  assert.equal(result.attempts, 2);
  assert.equal(result.prepared.recipe, "source.review");
});

test("the planner advertises compatible recipes and projects known named fields without coercion", async () => {
  const runtime = createWorkflow(), input = { path: "bibliography.json" };
  const path = { "@": "input.path" }, draft = { r: "research.screen_file", a: { path } };
  const planner = createPlanner({ runtime, model, fetcher: async (url, options) => {
    const { messages } = JSON.parse(options.body);
    assert.match(messages.at(-1).content, /Built-in recipes.*research\.screen_file/);
    assert(!messages.at(-1).content.includes(input.path));
    return reply(draft);
  } });
  const reduced = await planner.plan("Only the shortlist IDs", { input, resultShape: { ids: "array" } });
  assert.deepEqual(reduced.prepared.plan.return, { ids: { $ref: "result.ids" } });
  assert.throws(() => compileDraft({ ...draft, o: { ids: { "@": "1" } } }, { runtime, input, resultShape: { ids: "array" } }), /must be array, not object/);
  assert.throws(() => compileDraft(draft, { runtime, input, resultShape: { eligible: "boolean" } }), /must be boolean, not integer|must match exactly/);
});

test("an application can add and compose a previously unknown operation without a benchmark profile", async () => {
  const runtime = createWorkflow({ extensions: [operation("local.storage_review", "Compute occupied capacity and review flag",
    { used: { type: "number", min: 0 }, capacity: { type: "number", min: 1 } }, ({ used, capacity }) => ({
      bytesFree: capacity - used, needsReview: used * 10 >= capacity * 9,
    }))] });
  const draft = { s: [
    ["local.storage_review", { used: { "@": "input.used" }, capacity: { "@": "input.capacity" } }],
    ["math.compute", { left: { "@": "1.bytesFree" }, right: 2, operator: "divide" }],
  ], o: { perWorker: { "@": "2" }, review: { "@": "1.needsReview" } } };
  const input = { used: 92, capacity: 100 }, resultShape = { perWorker: "integer", review: "boolean" };
  const compiler = createPlanner({ runtime, model, fetcher: async () => reply(draft) });
  const plan = await compiler.plan("Reserve equal capacity for two workers and flag when usage reaches 90 percent", { input, resultShape });
  assert.deepEqual((await compiler.run(plan.prepared, input)).result, { perWorker: 4, review: true });
});

test("the evidence gate accepts an equivalent named projection, but not a guessed value", () => {
  const runtime = createWorkflow(), input = { path: "records.json" }, resultShape = { ids: "array" };
  const draft = { r: "research.screen_file", a: { path: { "@": "input.path" } } };
  const options = { runtime, input, resultShape, requireEvidence: true };
  const compiled = compileDraft({ ...draft, o: { "@": "1.ids" } }, options);
  assert.deepEqual(compiled.plan.return, { ids: { $ref: "result.ids" } });
  assert.throws(() => compileDraft({ ...draft, o: { ids: [] } }, options), /must reference a computed tool/);
});

test("declared recipe controls reach the same snapshot policy guard as primitive calls", async () => {
  const { mkdtempDisposable, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  await using temp = await mkdtempDisposable(join(tmpdir(), "workflow-policy-"));
  const runtime = createWorkflow({ workspace: temp.path }), input = { path: "ratio.json" };
  await writeFile(join(temp.path, input.path), '{"numerator":3,"denominator":8,"scale":100,"places":0}');
  const draft = { r: "math.ratio_file", a: { path: { "@": "input.path" }, places: 2 } };
  const options = { runtime, input, resultShape: { value: "string" }, requireEvidence: true };
  const compiler = createPlanner({ runtime, model });
  assert.deepEqual((await compiler.run(compileDraft(draft, options), input)).result, { value: "37.50" });
  await assert.rejects(() => compiler.run(compileDraft({ ...draft, a: { ...draft.a, scale: 1 } }, options), input), { code: "POLICY_CONFLICT" });
  assert.throws(() => compileDraft({ ...draft, a: { ...draft.a, denominator: 1 } }, options), /Unexpected planner fields/);
});

test("bare same-name recipe projections bind to the declared result, never to an invented alias", () => {
  const runtime = createWorkflow(), input = { path: "debian.txt" };
  const draft = { r: "os.inspect_package", a: { path: { "@": "input.path" } } };
  const options = { runtime, input, resultShape: { architecture: "string", installedKiB: "integer" }, requireEvidence: true };
  const result = compileDraft({ ...draft, o: { architecture: { "@": "architecture" }, installedKiB: { "@": "installedKiB" } } }, options);
  assert.deepEqual(result.plan.return, { architecture: { $ref: "result.architecture" }, installedKiB: { $ref: "result.installedKiB" } });
  assert.throws(() => compileDraft({ ...draft, o: { architecture: { "@": "platform" }, installedKiB: { "@": "installedKiB" } } }, options), /Expected earlier step/);
  assert.throws(() => compileDraft({ ...draft, o: { invented: { "@": "invented" } } }, options), /Expected earlier step/);
});
