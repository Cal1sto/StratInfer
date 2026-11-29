import { builtinOperations } from "./catalog.mjs";
import { createRuntime, operation, WorkflowError } from "./runtime.mjs";
import { workspaceOperations, workspaceWriteOperation } from "./workspace.mjs";

const ref = path => ({ $ref: path });
const step = (id, op, args) => ({ id, op, args });
const recipe = (description, inputs, steps, result, defaults = {}) => ({
  description, inputs, defaults, plan: { version: 1, steps, ...(result === undefined ? {} : { return: result }) },
});
const library = new Map(Object.entries({
  "repo.inventory": recipe("Inventory a bounded repository slice", ["path"], [
    step("files", "files.list", { path: ref("input.path"), limit: ref("input.limit") }),
    step("summary", "code.inventory", { files: ref("files.files") }),
  ], { counts: ref("summary"), partial: ref("files.truncated") }, { limit: 400 }),
  "repo.triage": recipe("Locate source references without shipping whole files", ["path", "query"], [
    step("matches", "files.search", { path: ref("input.path"), query: ref("input.query"), limit: ref("input.limit") }),
  ], undefined, { limit: 12 }),
  "source.review": recipe("Count source lines and find TODO/FIXME/HACK markers in a window", ["path"], [
    step("file", "files.read", { path: ref("input.path"), lines: 600 }),
    step("markers", "code.todos", { text: ref("file.text") }),
  ], { totalLines: ref("file.totalLines"), markers: ref("markers") }),
  "docs.review": recipe("Markdown outline and links from the first 600 lines", ["path"], [
    step("file", "files.read", { path: ref("input.path"), lines: 600 }),
    step("heading", "docs.outline", { text: ref("file.text") }),
    step("links", "docs.references", { text: ref("file.text") }),
  ], { headings: ref("heading"), urls: ref("links"), totalLines: ref("file.totalLines") }),
  "docs.references": recipe("Extract a URL array from supplied raw text, not a path", ["text"], [
    step("links", "docs.references", { text: ref("input.text") }),
  ]),
  "csv.summary": recipe("Compute column statistics from local CSV text", ["text", "field"], [
    step("table", "data.csv", { text: ref("input.text") }),
    step("column", "data.column", { rows: ref("table.rows"), field: ref("input.field"), numeric: true }),
    step("stats", "stats.describe", { values: ref("column") }),
  ]),
  "csv.frequency": recipe("Count categorical values from local CSV text", ["text", "field"], [
    step("table", "data.csv", { text: ref("input.text") }),
    step("column", "data.column", { rows: ref("table.rows"), field: ref("input.field") }),
    step("frequency", "data.frequency", { values: ref("column") }),
  ]),
  "media.inspect": recipe("Inspect local PCM/float WAV or PNG metadata", ["path"], [
    step("metadata", "media.inspect", { path: ref("input.path") }),
  ]),
  "media.duration": recipe("Return only the duration number in seconds for a local PCM/float WAV", ["path"], [
    step("metadata", "media.inspect", { path: ref("input.path") }),
  ], ref("metadata.seconds")),
  "tasks.order": recipe("Create dependency-ready batches for agent handoffs", ["tasks"], [
    step("layers", "planning.order", { tasks: ref("input.tasks") }),
  ]),
  "eval.binary": recipe("Score binary predictions without sending examples to the agent", ["expected", "predicted"], [
    step("metrics", "quality.binary", { expected: ref("input.expected"), predicted: ref("input.predicted") }),
  ]),
  "quality.verify": recipe("Compare a workspace artifact against a known SHA-256", ["path", "sha256"], [
    step("artifact", "files.fingerprint", { path: ref("input.path") }),
    step("match", "quality.equal", { left: ref("artifact.sha256"), right: ref("input.sha256") }),
    step("gate", "quality.require", { condition: ref("match"), message: "Artifact checksum does not match" }),
  ], { verified: ref("gate"), artifact: ref("artifact") }),
}));

function invalid(message) {
  throw new WorkflowError("INVALID_REQUEST", message);
}

export function createWorkflow({ extensions = [], allowWrite = false, ...options } = {}) {
  const runtime = createRuntime({ ...options, operations: [...builtinOperations, ...workspaceOperations, ...(allowWrite === true ? [workspaceWriteOperation] : []), ...extensions] });
  return {
    ...runtime,
    recipes() {
      return [...library].map(([id, { description, inputs, defaults }]) => ({
        id, description, inputs: [...inputs], ...(Object.keys(defaults).length ? { defaults: structuredClone(defaults) } : {}),
      }));
    },
    recipePlan(name) {
      const selected = library.get(name);
      if (!selected) throw new WorkflowError("UNKNOWN_RECIPE", "Unknown workflow recipe");
      return structuredClone(selected.plan);
    },
    runRecipe(name, input = {}, options = {}) {
      const selected = library.get(name);
      if (!selected) throw new WorkflowError("UNKNOWN_RECIPE", "Unknown workflow recipe");
      const allowed = [...selected.inputs, ...Object.keys(selected.defaults)];
      if (!input || typeof input !== "object" || Array.isArray(input) ||
          !Object.keys(input).every(key => allowed.includes(key)) || !selected.inputs.every(key => Object.hasOwn(input, key))) {
        invalid(`Recipe expects these inputs: ${selected.inputs.join(", ")}`);
      }
      return runtime.run(selected.plan, { ...options, input: { ...selected.defaults, ...input } });
    },
    async dispatch(request) {
      const fields = {
        catalog: ["domain", "detail"], recipes: [], validate: ["plan"],
        run: ["plan", "input", "trace"], recipe: ["name", "input", "trace"],
      };
      if (!request || typeof request !== "object" || Array.isArray(request) || typeof request.action !== "string" ||
          !Object.hasOwn(fields, request.action) || !Object.keys(request).every(key => key === "action" || fields[request.action].includes(key))) {
        invalid("Expected a catalog, recipes, validate, run or recipe request");
      }
      if ((request.trace !== undefined && typeof request.trace !== "boolean") ||
          (request.detail !== undefined && typeof request.detail !== "boolean") ||
          (request.domain !== undefined && (typeof request.domain !== "string" || !/^[a-z][a-z0-9_]*$/.test(request.domain)))) invalid("Invalid request options");
      if (request.action === "catalog") return { ok: true, result: runtime.catalog(request) };
      if (request.action === "recipes") return { ok: true, result: this.recipes() };
      if (request.action === "validate") return { ok: true, result: runtime.validate(request.plan) };
      if (request.action === "recipe") return this.runRecipe(request.name, request.input, { trace: request.trace });
      return runtime.run(request.plan, { input: request.input, trace: request.trace });
    },
  };
}

export { operation, WorkflowError };
