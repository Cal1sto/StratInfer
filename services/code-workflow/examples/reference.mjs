#!/usr/bin/env node
import assert from "node:assert/strict";
import { mkdtempDisposable, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createWorkflow } from "../index.mjs";
import { compileDraft, createPlanner } from "../planner.mjs";
import { fixtureInputs, operationArgs, recipeInputs, workflows, writeFixtures } from "./reference-fixtures.mjs";

const jsonFile = new URL("./reference.json", import.meta.url);
const markdownFile = new URL("../../../docs/code-workflow-reference.md", import.meta.url);
const scheduleFile = new URL("./repo-review.schedule.json", import.meta.url);
const writeId = "files.write_text";
const tick = String.fromCharCode(96);
const inline = value => tick + value + tick;
const compact = value => JSON.stringify(value);
const pretty = value => JSON.stringify(value, null, 2);
const fence = (value, expanded = false) => [tick.repeat(3) + "json", expanded ? pretty(value) : compact(value), tick.repeat(3)].join("\n");
const kinds = ["operation", "recipe", "workflow", "schedule"];

function assertCoverage(entries, samples, kind) {
  assert.deepEqual(entries.map(entry => entry.id).sort(), Object.keys(samples).sort(), "Update " + kind + " examples to match the live registry");
}

async function executeExample(entry, directory) {
  const runtime = createWorkflow({ workspace: directory, allowWrite: entry.kind === "operation" && entry.id === writeId });
  if (entry.kind === "schedule") {
    const { createScheduler } = await import("../scheduler.mjs");
    const at = Date.parse(entry.config.schedules[0].at);
    const scheduler = createScheduler({ workflow: runtime, config: entry.config, clock: () => at });
    try {
      assert.deepEqual(await scheduler.tick({ at: at - 1 }), []);
      const records = await scheduler.tick({ at });
      assert.equal(records.length, 1);
      assert.equal(records[0].status, "completed");
      assert.deepEqual(await scheduler.tick({ at }), []);
      return records[0];
    } finally { await scheduler.close(); }
  }
  if (entry.expanded) {
    runtime.validate(entry.expanded.plan);
    const named = await runtime.dispatch(entry.request);
    assert.deepEqual(await runtime.dispatch(entry.expanded), named, entry.id);
    return named.result;
  }
  runtime.validate(entry.request.plan);
  return (await runtime.dispatch(entry.request)).result;
}

async function definitions() {
  const runtime = createWorkflow({ allowWrite: true });
  const operations = runtime.catalog({ detail: true }), recipes = runtime.recipes();
  assertCoverage(operations, operationArgs, "operation");
  assertCoverage(recipes, recipeInputs, "recipe");
  const config = JSON.parse(await readFile(scheduleFile, "utf8"));
  return [
    ...operations.map(({ id, description, args }) => ({
      kind: "operation", id, domain: id.split(".")[0], description, args,
      access: id === writeId ? "host-write-opt-in" : "read-only",
      request: { action: "run", plan: { version: 1, steps: [{ id: "result", op: id, args: operationArgs[id] }] } },
    })),
    ...recipes.map(({ id, ...descriptor }) => {
      const input = recipeInputs[id];
      return {
        kind: "recipe", id, domain: id.split(".")[0], ...descriptor,
        request: { action: "recipe", name: id, input },
        expanded: { action: "run", input: { ...descriptor.defaults, ...input }, plan: runtime.recipePlan(id, Object.keys(input)) },
      };
    }),
    ...workflows.map(entry => ({ kind: "workflow", ...entry })),
    { kind: "schedule", id: "repo-review", domain: "repo", description: "Recurring README check with a word threshold, a conditional outline and UTC bounds.", config },
  ];
}

function referencedFixtures(request) {
  const names = new Set();
  function collect(value) {
    if (typeof value === "string" && Object.hasOwn(fixtureInputs, value)) names.add(value);
    if (value && typeof value === "object") Object.values(value).forEach(collect);
  }
  collect(request);
  return Object.fromEntries([...names].map(name => [name, fixtureInputs[name]]));
}

function compactPlan(plan) {
  const numbers = new Map(plan.steps.map(({ id }, index) => [id, String(index + 1)]));
  function translate(value) {
    if (Array.isArray(value)) return value.map(translate);
    if (value === null || typeof value !== "object" || Object.hasOwn(value, "$literal")) return value;
    if (Object.hasOwn(value, "$ref")) {
      const [id, ...fields] = value.$ref.split(".");
      return { "@": [numbers.get(id) ?? id, ...fields].join(".") };
    }
    return Object.fromEntries(Object.entries(value).map(([field, item]) => [field, translate(item)]));
  }
  const steps = plan.steps.map(({ op, args, when, afterMs }) => {
    const tuple = [op, translate(args)];
    if (when !== undefined || afterMs !== undefined) tuple.push(translate(when ?? null));
    if (afterMs !== undefined) tuple.push(translate(afterMs));
    return tuple;
  });
  return { s: steps, ...(Object.hasOwn(plan, "return") ? { o: translate(plan.return) } : {}) };
}

function draftExample(entry) {
  if (entry.access === "host-write-opt-in") return;
  if (entry.kind === "recipe") {
    const bindings = Object.fromEntries(Object.keys(entry.request.input).map(key => [key, { "@": "input." + key }]));
    return { r: entry.id, a: bindings };
  }
  if (entry.kind === "schedule") {
    const { plan, input, ...schedule } = entry.config.schedules[0];
    return { ...compactPlan(plan), schedule };
  }
  return compactPlan(entry.request.plan);
}

export async function buildReference() {
  await using temporary = await mkdtempDisposable(join(tmpdir(), "workflow-reference-"));
  await writeFixtures(temporary.path);
  const runtime = createWorkflow({ workspace: temporary.path });
  const planner = createPlanner({ runtime, model: "reference-only" });
  const entries = [];
  for (const entry of await definitions()) {
    const expected = await executeExample(entry, temporary.path).catch(error => {
      throw Error(entry.kind + " " + entry.id + ": " + error.message, { cause: error });
    });
    if (Object.hasOwn(entry, "expected")) assert.deepEqual(expected, entry.expected, entry.id);
    const fixtures = referencedFixtures(entry.request ?? entry.config);
    const draft = draftExample(entry);
    if (draft) {
      const input = entry.request?.input ?? entry.config?.schedules[0].input ?? {};
      const prepared = compileDraft(draft, { runtime, input });
      if (prepared.schedule) {
        const replay = { ...entry, config: planner.schedule(prepared, input) };
        assert.deepEqual(await executeExample(replay, temporary.path), expected, entry.id);
      } else {
        assert.deepEqual((await planner.run(prepared, input)).result, expected, entry.id);
      }
    }
    entries.push({ ...entry, expected, ...(draft ? { draft } : {}), ...(Object.keys(fixtures).length ? { fixtures } : {}) });
  }
  return { version: 1, workflowVersion: 1, counts: Object.fromEntries(kinds.map(kind => [kind, entries.filter(entry => entry.kind === kind).length])), entries };
}

function fields(args) {
  return Object.entries(args).map(([field, rule]) => {
    const parts = [rule.integer ? "integer" : rule.type, rule.optional ? "optional" : "required"];
    if (rule.min !== undefined) parts.push("min " + rule.min);
    if (rule.max !== undefined) parts.push((rule.type === "array" || rule.type === "string" ? "max length " : "max ") + rule.max);
    if (rule.enum) parts.push("allowed " + inline(compact(rule.enum)));
    return inline(field) + ": " + parts.join(", ");
  }).join("; ");
}

export function renderMarkdown(reference) {
  const title = { operation: "Operations and snippets", recipe: "Named recipes", workflow: "Complete workflow examples", schedule: "Existing schedule" };
  const lines = [
    "# Code Workflow: complete built-in reference", "",
    "Generated from the local registry by " + inline("node services/code-workflow/examples/reference.mjs --write") + ". Do not edit by hand.", "",
    "See the [handbook](code-workflow-handbook.md) for composition, safety and maintenance, and the [Qwen guide](code-workflow-qwen-guide.md) for model selection and compact drafts.", "",
    "Inventory: **" + reference.counts.operation + " operations (one host-write opt-in), " + reference.counts.recipe + " registered recipes, " +
      reference.counts.workflow + " example workflows, " + reference.counts.schedule + " schedule**.", "",
    "Every snippet below was run against a disposable example workspace. Results show the inner " + inline("result") + " value (the schedule shows one slot record). " +
      "Filenames, inputs and outputs are instructional fixtures, not production measurements. Substitute real inputs when replaying against your own workspace.", "",
    "To get one matching record without including this entire page in a prompt, or to run it safely:", "",
    "- " + inline("node services/code-workflow/examples/reference.mjs --kind recipe --id docs.review"),
    "- " + inline("node services/code-workflow/examples/reference.mjs --kind recipe --id docs.review --run"), "",
    "Machine-readable copy: [reference.json](../services/code-workflow/examples/reference.json).", "",
  ];
  for (const kind of kinds) {
    lines.push("## " + title[kind], "");
    for (const entry of reference.entries.filter(item => item.kind === kind)) {
      lines.push("### " + inline(entry.id), "", entry.description, "");
      if (entry.args) lines.push("**Arguments:** " + fields(entry.args) + ".", "");
      if (entry.access === "host-write-opt-in") lines.push("**Host opt-in only.** The standard CLI and MCP facade cannot execute this snippet. " +
        "The reference runner allows it only against its disposable fixture. For real use, require independent approval of the replacement and its expected digest.", "");
      if (entry.inputs) {
        lines.push("**Required inputs:** " + entry.inputs.map(inline).join(", ") + "." +
          (entry.defaults ? " **Defaults (overridable):** " + inline(compact(entry.defaults)) + "." : "") +
          (entry.optional ? " **Optional operation inputs:** " + entry.optional.map(inline).join(", ") + "." : ""), "");
        lines.push("**Steps:** " + entry.expanded.plan.steps.map(step => inline(step.op)).join(" → ") + ".", "");
      }
      if (kind === "workflow") lines.push("**Role:** " + entry.domain + ". This graph is not a registered recipe; submit the complete request.", "");
      lines.push(fence(entry.config ?? entry.request, kind === "workflow" || kind === "schedule"), "", "**Example result:** " + inline(compact(entry.expected)) + ".", "");
      if (entry.expanded) lines.push("<details><summary>Expanded workflow with bound input and defaults</summary>", "", fence(entry.expanded), "", "</details>", "");
      if (entry.draft) lines.push("<details><summary>Compact Qwen draft</summary>", "", fence(entry.draft), "", "</details>", "");
      if (entry.fixtures) lines.push("<details><summary>Input fixture content or media description</summary>", "", fence(entry.fixtures), "", "</details>", "");
    }
  }
  return lines.join("\n");
}

async function syncReference(mode) {
  const reference = await buildReference();
  for (const [file, contents] of [[jsonFile, pretty(reference) + "\n"], [markdownFile, renderMarkdown(reference)]]) {
    if (mode === "write") await writeFile(file, contents);
    else {
      let actual = "";
      try { actual = await readFile(file, "utf8"); }
      catch (error) { if (error.code !== "ENOENT") throw error; }
      assert.equal(actual.replaceAll("\r\n", "\n") === contents, true, "Stale reference: " + fileURLToPath(file) + " (run reference.mjs --write)");
    }
  }
  console.log(compact({ ok: true, mode, counts: reference.counts }));
}

async function main() {
  const { values } = parseArgs({ options: {
    kind: { type: "string" }, id: { type: "string" }, domain: { type: "string" },
    summary: { type: "boolean" }, run: { type: "boolean" }, write: { type: "boolean" }, check: { type: "boolean" },
  } });
  if (values.write || values.check) {
    if (Object.keys(values).length !== 1) throw Error("--write and --check cannot be combined with other options");
    return syncReference(values.write ? "write" : "check");
  }
  if (values.kind && !kinds.includes(values.kind)) throw Error("Use --kind operation, recipe, workflow or schedule");
  if (values.run && values.summary) throw Error("Choose --run or --summary");
  const { version, entries } = JSON.parse(await readFile(jsonFile, "utf8"));
  const matching = entries.filter(entry => (!values.kind || values.kind === entry.kind) &&
    (!values.id || values.id === entry.id) && (!values.domain || values.domain === entry.domain));
  if (!matching.length) throw Error("No entries match the selection");
  if (values.run) {
    if (!values.id || matching.length !== 1) throw Error("--run requires one exact --id; use --kind to disambiguate");
    const [entry] = matching;
    await using temporary = await mkdtempDisposable(join(tmpdir(), "workflow-example-"));
    await writeFixtures(temporary.path);
    const result = await executeExample(entry, temporary.path);
    assert.deepEqual(result, entry.expected, entry.id);
    console.log(pretty({ ok: true, kind: entry.kind, id: entry.id, result }));
    return;
  }
  const selected = values.summary ? matching.map(({ kind, id, domain, description }) => ({ kind, id, domain, description })) : matching;
  console.log(pretty({ version, entries: selected }));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await main(); }
  catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
