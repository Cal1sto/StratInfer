import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempDisposable, mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createWorkflow, operation } from "../index.mjs";

const ref = path => ({ $ref: path });
const step = (id, op, args, when) => ({ id, op, args, ...(when === undefined ? {} : { when }) });
const plan = (steps, result) => ({ version: 1, steps, ...(result === undefined ? {} : { return: result }) });
const single = (op, args) => plan([step("value", op, args)]);

test("a chain passes private intermediates locally and selects only the final result", async () => {
  const runtime = createWorkflow();
  const outcome = await runtime.run(plan([
    step("parsed", "data.json", { text: ref("input.source") }),
    step("numbers", "data.column", { rows: ref("parsed.rows"), field: "score", numeric: true }),
    step("summary", "stats.describe", { values: ref("numbers") }),
  ], { count: ref("summary.count"), median: ref("summary.median") }), {
    input: { source: JSON.stringify({ rows: [{ score: "6", memo: "private" }, { score: 2 }] }) }, trace: true,
  });
  assert.deepEqual(outcome.result, { count: 2, median: 4 });
  assert.equal(outcome.trace.length, 3);
  assert(!JSON.stringify(outcome).includes("private"));
});

test("CSV recipes handle quoted fields, CRLF, numeric conversion and invalid inputs", async () => {
  const runtime = createWorkflow();
  const result = await runtime.runRecipe("csv.summary", { text: 'name,score\r\n"one,""two""",1\r\n"three\nfour",3\r\n', field: "score" });
  assert.equal(result.result.mean, 2);
  assert.equal(result.result.count, 2);
  await assert.rejects(() => runtime.runRecipe("csv.summary", { text: "score\nNaN", field: "score" }), { code: "STEP_FAILED", step: "column" });
  await assert.rejects(() => runtime.run(single("data.csv", { text: "a,a\n1,2" })), /unique/);
  await assert.rejects(() => runtime.run(single("data.csv", { text: 'a\n"x"junk' })), /CSV quoting/);
});

test("agent task planning rejects cycles and evaluation returns only metrics", async () => {
  const runtime = createWorkflow();
  const tasks = [{ id: "ship", dependsOn: ["test"] }, { id: "test", dependsOn: ["build"] }, { id: "build", dependsOn: [] }];
  assert.deepEqual((await runtime.runRecipe("tasks.order", { tasks })).result.layers, [["build"], ["test"], ["ship"]]);
  tasks[2].dependsOn = ["ship"];
  await assert.rejects(() => runtime.runRecipe("tasks.order", { tasks }), /cycle/);
  const { result } = await runtime.runRecipe("eval.binary", { expected: [true, false, true], predicted: [true, true, false] });
  assert.equal(result.f1, 0.5);
  assert.equal(result.accuracy, 1 / 3);
});

test("conditions skip steps; literals escape reference syntax; missing values fail closed", async () => {
  const runtime = createWorkflow();
  const body = plan([
    step("equal", "quality.equal", { left: { $literal: { $ref: "not-an-id" } }, right: ref("input.data") }),
    step("skipped", "quality.require", { condition: false, message: "never run" }, false),
    step("gate", "quality.require", { condition: ref("equal"), message: "must compare" }, true),
  ], { verified: ref("gate"), skipped: ref("skipped") });
  assert.deepEqual((await runtime.run(body, { input: { data: { $ref: "not-an-id" } } })).result, { verified: true, skipped: null });
  await assert.rejects(() => runtime.run(body), { code: "BAD_REFERENCE", step: "equal" });
});

test("Boolean operation results choose alternate steps and timers are cancellable", async () => {
  const runtime = createWorkflow();
  const body = plan([
    step("enough", "logic.compare", { left: ref("input.score"), operator: "gte", right: 80 }),
    step("approved", "logic.all", { values: [ref("enough"), ref("input.reviewed")] }),
    step("needs-review", "logic.not", { value: ref("approved") }),
    { ...step("verify", "quality.require", { condition: true, message: "verification" }, ref("approved")), afterMs: ref("input.delay") },
    { ...step("report", "quality.equal", { left: 1, right: 1 }, ref("needs-review")), afterMs: 2 },
  ], { verified: ref("verify"), review: ref("report") });
  assert.deepEqual((await runtime.run(body, { input: { score: 75, reviewed: true } })).result, { verified: null, review: true });
  assert.deepEqual((await runtime.run(body, { input: { score: 85, reviewed: true, delay: 2 } })).result, { verified: true, review: null });
  await assert.rejects(() => runtime.run(single("time.wait", { milliseconds: 2000 }), { signal: AbortSignal.timeout(5) }), { code: "CANCELLED" });
  await assert.rejects(() => runtime.run(plan([{ ...step("value", "time.wait", { milliseconds: 0 }), afterMs: 90_000 }])), /afterMs/);
});

test("validation rejects unknown operations, invalid types, forward refs and prototype paths", () => {
  const runtime = createWorkflow();
  assert.throws(() => runtime.validate(single("shell.run", {})), { code: "UNKNOWN_OPERATION" });
  assert.throws(() => runtime.validate(single("text.measure", { text: 10 })), /must be string/);
  assert.throws(() => runtime.validate(single("text.measure", { text: ref("value") })), /forward reference/);
  assert.throws(() => runtime.validate(single("text.measure", { text: ref("input.constructor") })), /Invalid reference path/);
  assert.throws(() => runtime.validate(single("text.measure", { text: "", extra: true })), /Invalid operation arguments/);
  assert.throws(() => runtime.validate(plan(Array.from({ length: 33 }, (_, index) => step("row" + index, "text.measure", { text: "" })))), /1–32 steps/);
  assert.throws(() => createWorkflow({ extensions: [operation("text.measure", "duplicate", {}, () => false)] }), /duplicate/);
});

test("output, aggregate intermediates, deadline and external cancellation are bounded", async () => {
  const hold = setInterval(() => {}, 1000);
  try {
    const runtime = createWorkflow({ outputBytes: 128, timeoutMs: 20, extensions: [
      operation("local.large", "fixed fixture", {}, () => "x".repeat(100_000)),
      operation("local.wait", "waiting fixture", {}, () => new Promise(() => {})),
    ] });
    await assert.rejects(() => runtime.run(single("local.large", {})), { code: "OUTPUT_LIMIT" });
    await assert.rejects(() => runtime.run(plan(["first", "second", "third"].map(id => step(id, "local.large", {})), true)), { code: "INTERMEDIATE_LIMIT" });
    await assert.rejects(() => runtime.run(single("local.wait", {})), { code: "TIMEOUT", step: "value" });
    await assert.rejects(() => runtime.run(single("local.wait", {}), { signal: AbortSignal.abort() }), { code: "CANCELLED", step: "value" });
  } finally { clearInterval(hold); }
});

test("workspace recipes are read-only and reject traversal, hidden paths and device names", async () => {
  await using root = await mkdtempDisposable(join(tmpdir(), "stratinfer-workflow-"));
  await mkdir(join(root.path, "src"));
  await writeFile(join(root.path, "src", "README.md"), "# Project\n\n```\n# code\n```\n## Details\nhttps://example.com.\n");
  await writeFile(join(root.path, "src", "app.mjs"), "// TODO evidence\n");
  await writeFile(join(root.path, "src", ".env"), "TOKEN=value");
  await writeFile(join(root.path, "src", "cert.pem"), "PRIVATE");
  const runtime = createWorkflow({ workspace: root.path });
  const review = await runtime.runRecipe("docs.review", { path: "src/README.md" });
  assert.deepEqual(review.result.headings.map(item => item.title), ["Project", "Details"]);
  assert.deepEqual(review.result.urls, ["https://example.com"]);
  const matches = await runtime.runRecipe("repo.triage", { path: ".", query: "TODO" });
  assert.equal(matches.result.hits[0].path, "src/app.mjs");
  const inventory = await runtime.runRecipe("repo.inventory", { path: "." });
  assert.equal(inventory.result.counts.count, 2);
  for (const path of ["../secret", "src\\..\\secret", "C:secret", "/etc/passwd", "src/.env", "src/cert.pem", "src/NUL.txt", "src/file:stream", "src/missing"]) {
    await assert.rejects(() => runtime.run(single("files.read", { path })), error => error.code === "STEP_FAILED" && !error.message.includes(root.path));
  }
});

test("workspace does not follow links outside its root", async testContext => {
  await using root = await mkdtempDisposable(join(tmpdir(), "stratinfer-workflow-"));
  await using outside = await mkdtempDisposable(join(tmpdir(), "stratinfer-workflow-outside-"));
  await writeFile(join(outside.path, "external.txt"), "external");
  try { await symlink(outside.path, join(root.path, "link"), process.platform === "win32" ? "junction" : "dir"); }
  catch (error) { if (["EPERM", "EACCES"].includes(error.code)) { testContext.skip("Link creation unavailable"); return; } throw error; }
  const runtime = createWorkflow({ workspace: root.path });
  await assert.rejects(() => runtime.run(single("files.read", { path: "link/external.txt" })), /junctions/);
  assert.deepEqual((await runtime.run(single("files.list", {}))).result.files, []);
});

test("guarded writes are host-only and reject stale digests", async () => {
  await using root = await mkdtempDisposable(join(tmpdir(), "stratinfer-workflow-"));
  const path = "source.txt", target = join(root.path, path);
  await writeFile(target, "old data");
  const readonly = createWorkflow({ workspace: root.path });
  const writer = createWorkflow({ workspace: root.path, allowWrite: true });
  const { result: { sha256 } } = await readonly.run(single("files.fingerprint", { path }));
  const change = single("files.write_text", { path, text: "new data", expectedSha256: sha256 });
  await assert.rejects(() => readonly.run(change), { code: "UNKNOWN_OPERATION" });
  assert.equal((await writer.run(change)).result.changed, true);
  assert.equal(await readFile(target, "utf8"), "new data");
  await assert.rejects(() => writer.run(change), /changed/);
});

test("media metadata is read from bounded headers without decoding", async () => {
  await using root = await mkdtempDisposable(join(tmpdir(), "stratinfer-workflow-"));
  const png = Buffer.alloc(33);
  Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").copy(png);
  png.writeUInt32BE(768, 16);
  png.writeUInt32BE(1024, 20);
  png[24] = 8;
  await writeFile(join(root.path, "image.png"), png);
  const wav = Buffer.alloc(44 + 16_000);
  wav.write("RIFF", 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16_000, 28); wav.writeUInt16LE(16, 34);
  wav.write("data", 36); wav.writeUInt32LE(16_000, 40);
  await writeFile(join(root.path, "voice.wav"), wav);
  const runtime = createWorkflow({ workspace: root.path });
  assert.equal((await runtime.runRecipe("media.inspect", { path: "image.png" })).result.height, 1024);
  assert.equal((await runtime.runRecipe("media.inspect", { path: "voice.wav" })).result.seconds, 1);
});

test("the direct CLI returns a compact JSON response without MCP", () => {
  const entry = fileURLToPath(new URL("../cli.mjs", import.meta.url));
  const call = input => spawnSync(process.execPath, [entry], { input, encoding: "utf8", timeout: 5000 });
  const catalog = call('{"action":"catalog","domain":"math","detail":true}');
  assert.equal(catalog.status, 0);
  assert.deepEqual(JSON.parse(catalog.stdout).result.map(item => item.id).sort(), ["math.compute", "math.convert", "math.scaled_ratio", "math.scaled_ratio_file"]);
  const invalid = call("not JSON");
  assert.equal(invalid.status, 1);
  assert.equal(JSON.parse(invalid.stdout).error.code, "INVALID_JSON");
});
