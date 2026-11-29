import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempDisposable, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createWorkflow, operation } from "../index.mjs";
import { createScheduler } from "../scheduler.mjs";

const date = "2030-01-01T00:00:00Z", start = Date.parse(date);
const simple = { version: 1, steps: [{ id: "check", op: "quality.equal", args: { left: 5, right: 5 } }] };
const configOf = (...schedules) => ({ version: 1, schedules });
const entry = { id: "check", at: date, plan: simple };

test("one-shot and intervals run only when due; missed intervals are collapsed and until stops later runs", async () => {
  let current = start - 1;
  const runner = createScheduler({ workflow: createWorkflow(), clock: () => current, config: configOf(
    entry, { ...entry, id: "recurring", everyMs: 2000, until: "2030-01-01T00:00:10Z" },
  ) });
  try {
    assert.deepEqual(await runner.tick(), []);
    current = start;
    assert.deepEqual((await runner.tick()).map(receipt => [receipt.id, receipt.slot, receipt.result]), [["check", start, true], ["recurring", start, true]]);
    assert.deepEqual(await runner.tick(), []);
    current = start + 9600;
    assert.deepEqual((await runner.tick()).map(receipt => [receipt.id, receipt.slot]), [["recurring", start + 8000]]);
    current = start + 11_000;
    assert.deepEqual(await runner.tick(), []);
  } finally { await runner.close(); }
});

test("a persistent checkpoint prevents replays across instances and restarts", async () => {
  await using root = await mkdtempDisposable(join(tmpdir(), "stratinfer-scheduler-"));
  const stateFile = join(root.path, "state.sqlite");
  let effects = 0;
  const workflow = createWorkflow({ extensions: [operation("local.record", "fixture", {}, () => ++effects)] });
  const config = configOf({ ...entry, plan: { version: 1, steps: [{ id: "effect", op: "local.record", args: {} }] } });
  const options = { workflow, config, stateFile, clock: () => start };
  const first = createScheduler(options), second = createScheduler(options);
  try {
    const receipts = await Promise.all([first.tick(), second.tick()]);
    assert.equal(receipts.flat().length, 1);
    assert.equal(second.status()[0].status, "completed");
  } finally { await Promise.all([first.close(), second.close()]); }
  const reopened = createScheduler(options);
  try {
    assert.deepEqual(await reopened.tick(), []);
    assert.equal(effects, 1);
  } finally { await reopened.close(); }
});

test("failed schedule slots stay recorded without a hidden retry", async () => {
  const scheduler = createScheduler({ workflow: createWorkflow(), clock: () => start,
    config: configOf({
      ...entry, plan: { version: 1, steps: [{ id: "gate", op: "quality.require", args: { condition: false, message: "blocked" } }] },
    }),
  });
  try {
    const [receipt] = await scheduler.tick();
    assert.equal(receipt.status, "failed");
    assert.equal(receipt.error.code, "STEP_FAILED");
    assert.deepEqual(await scheduler.tick(), []);
  } finally { await scheduler.close(); }
});

test("scheduler validates dates, plans, recipes and intervals before reserving a slot", () => {
  const workflow = createWorkflow();
  assert.throws(() => createScheduler({ workflow, config: configOf({ ...entry, at: "2030-02-30T00:00:00Z" }) }), /Invalid schedule date/);
  assert.throws(() => createScheduler({ workflow, config: configOf({ ...entry, everyMs: 10 }) }), /everyMs/);
  assert.throws(() => createScheduler({ workflow, config: configOf(entry, entry) }), /duplicate/);
  assert.throws(() => createScheduler({ workflow, config: configOf({ id: "bad", at: date, recipe: "csv.summary" }) }), /invalid recipe input/);
});

test("the shipped schedule runs a conditional multi-step workflow on a local artifact", async () => {
  await using root = await mkdtempDisposable(join(tmpdir(), "stratinfer-scheduler-"));
  await writeFile(join(root.path, "README.md"), "# Manual\n" + "word ".repeat(55));
  const config = JSON.parse(await readFile(new URL("../examples/repo-review.schedule.json", import.meta.url), "utf8"));
  const at = Date.parse(config.schedules[0].at);
  const scheduler = createScheduler({ workflow: createWorkflow({ workspace: root.path }), config, clock: () => at });
  try {
    const [receipt] = await scheduler.tick();
    assert.equal(receipt.status, "completed");
    assert.equal(receipt.result.ready, true);
    assert.equal(receipt.result.headings[0].title, "Manual");
    assert.deepEqual(await scheduler.tick(), []);
  } finally { await scheduler.close(); }
});

test("scheduler CLI runs a due recipe once and reuses the ledger", async () => {
  await using root = await mkdtempDisposable(join(tmpdir(), "stratinfer-scheduler-"));
  const config = join(root.path, "schedules.json"), state = join(root.path, "slots.sqlite");
  await writeFile(config, JSON.stringify(configOf({ id: "metrics", at: "2025-01-01T00:00:00Z",
    recipe: "eval.binary", input: { expected: [true], predicted: [true] },
  })));
  const cli = fileURLToPath(new URL("../scheduler-cli.mjs", import.meta.url));
  const call = () => spawnSync(process.execPath, [cli, "--config", config, "--state", state, "--once"], { encoding: "utf8", timeout: 5000 });
  const first = call();
  assert.equal(first.status, 0, first.stderr);
  assert.equal(JSON.parse(first.stdout).result.accuracy, 1);
  const second = call();
  assert.equal(second.status, 0, second.stderr);
  assert.equal(second.stdout, "");
});
