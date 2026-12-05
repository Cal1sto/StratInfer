import { performance } from "node:perf_hooks";
import { createHash } from "node:crypto";
import { builtinOperations } from "./catalog.mjs";
import { namedReferenceProjection, parseModelCommand, plannerCommand } from "./command-protocol.mjs";
import { compactCatalog } from "./compact-catalog.mjs";
import { snapshotResultTypes, snapshotTools } from "./domain-contracts.mjs";
import { assertResultShape, compatibleResultShape, describeCandidates, describeResultShape, outputShape, validateResult, valueType } from "./result-contract.mjs";
import { WorkflowError } from "./runtime.mjs";
import { validateSchedule } from "./scheduler.mjs";
import { workspaceOperations } from "./workspace.mjs";

const maxResponse = 96 * 1024;
const owns = (object, key) => Object.hasOwn(object, key);
const plain = value => value !== null && typeof value === "object" && !Array.isArray(value);
const capabilityError = (code, message) => new WorkflowError(code, message);
const keyPattern = /^[a-zA-Z0-9_-]{1,96}$/;
const reserved = new Set(["__proto__", "prototype", "constructor"]);

function require(condition, message) {
  if (!condition) throw capabilityError("INVALID_PLAN", message);
}

function exact(value, fields) {
  require(plain(value) && Object.keys(value).every(key => fields.includes(key)), "Unexpected planner fields. Allowed: " + fields.join(", "));
}

function pathValue(value, parts) {
  for (const key of parts) {
    require(keyPattern.test(key) && !reserved.has(key) && value !== null && typeof value === "object" && owns(value, key),
      "Input reference does not exist: input." + parts.join("."));
    value = value[key];
  }
  return value;
}

function translate(value, input, binding = false, depth = 0) {
  require(depth <= 18, "Planner result nesting limit exceeded");
  if (Array.isArray(value)) return value.map(item => translate(item, input, binding, depth + 1));
  if (!plain(value)) return value;
  if (owns(value, "$literal")) {
    exact(value, ["$literal"]);
    return binding ? value.$literal : value;
  }
  require(!owns(value, "$ref"), "Use compact @ references");
  if (owns(value, "@")) {
    exact(value, ["@"]);
    require(typeof value["@"] === "string", "Reference must be a string");
    const [head, ...tail] = value["@"].split(".");
    require(tail.length <= 12 && tail.every(part => keyPattern.test(part) && !reserved.has(part)), "Invalid compact reference");
    if (head === "input") {
      require(tail.length > 0, "Select a named input field");
      const selected = pathValue(input, tail);
      return binding ? selected : { $ref: `input.${tail.join(".")}` };
    }
    require(!binding && /^[1-9][0-9]?$/.test(head), "Expected earlier step number or input reference");
    return { $ref: ["s" + head, ...tail].join(".") };
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, translate(item, input, binding, depth + 1)]));
}

function rewriteRefs(value, rewrite) {
  if (Array.isArray(value)) return value.map(item => rewriteRefs(item, rewrite));
  if (!plain(value) || owns(value, "$literal")) return value;
  if (owns(value, "$ref")) return rewrite(value.$ref.split("."), value);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rewriteRefs(item, rewrite)]));
}

function selectTemplate(value, path) {
  if (!path.length) return value;
  if (plain(value) && owns(value, "$ref")) return { $ref: [value.$ref, ...path].join(".") };
  if (plain(value) && owns(value, "$literal")) return { $literal: pathValue(value.$literal, path) };
  require(value !== null && typeof value === "object" && owns(value, path[0]),
    `Recipe field '${path[0]}' does not exist; available fields: ${Object.keys(value ?? {}).slice(0, 10).join(", ")}`);
  return selectTemplate(value[path[0]], path.slice(1));
}

export const operationResultTypes = {
  ...snapshotResultTypes,
  ...Object.fromEntries(Object.entries(snapshotTools).map(([name, tool]) => [name, snapshotResultTypes[tool.op]])),
  "files.read": { start: "integer", totalLines: "integer", text: "string" },
  "files.excerpt": { excerpt: "string", totalLines: "integer" },
  "files.measure_text": { words: "integer", totalLines: "integer" },
  "files.fingerprint": { bytes: "integer", sha256: "string" },
  "files.provenance": { bytes: "integer", sha256: "string", totalLines: "integer" },
  "files.list": { files: "array", truncated: "boolean" },
  "files.search": { hits: "array", truncated: "boolean", skipped: "number" },
  "code.todos": "array", "docs.references": "array", "docs.outline": "array",
  "text.measure": { bytes: "integer", words: "integer", lines: "integer" },
  "stats.describe": { count: "integer", min: "number", max: "number", mean: "number", median: "number", standardDeviation: "number" },
  "text.lines": "string", "text.replace": "string", "integrity.sha256": "string",
  "math.compute": "number", "math.convert": "number", "time.delta": "number", "time.wait": "boolean",
  "logic.compare": "boolean", "logic.all": "boolean", "logic.any": "boolean", "logic.not": "boolean",
  "quality.equal": "boolean", "quality.require": "boolean",
};

function inferResult(plan, input) {
  const known = new Map(plan.steps.map(step => [step.id, step.when === undefined ? operationResultTypes[step.op] : undefined]));
  const literalShape = value => plain(value) ?
    Object.fromEntries(Object.entries(value).map(([key, item]) => [key, valueType(item)])) : valueType(value);
  function infer(template) {
    if (plain(template) && owns(template, "$ref")) {
      const [root, ...fields] = template.$ref.split(".");
      if (root === "input") return input === undefined ? undefined : literalShape(pathValue(input, fields));
      const source = known.get(root);
      return fields.length === 0 ? source : fields.length === 1 && plain(source) ? source[fields[0]] : undefined;
    }
    if (plain(template) && owns(template, "$literal")) return literalShape(template.$literal);
    if (plain(template)) return Object.fromEntries(Object.entries(template).map(([key, value]) => {
      const type = infer(value);
      return [key, plain(type) ? "object" : type];
    }));
    return valueType(template);
  }
  return plan.return === undefined ? known.get(plan.steps.at(-1).id) : infer(plan.return);
}

function validateConditions(plan, input) {
  const known = new Map();
  for (const step of plan.steps) {
    if (plain(step.when) && owns(step.when, "$ref")) {
      const [root, ...fields] = step.when.$ref.split(".");
      let type;
      if (root === "input") type = typeof pathValue(input, fields);
      else {
        const prior = known.get(root);
        const contract = operationResultTypes[prior?.op];
        if (typeof contract === "string" && fields.length === 0) type = contract;
        else if (plain(contract)) type = fields.length === 0 ? "object" : fields.length === 1 ? contract[fields[0]] : undefined;
      }
      require(type === undefined || type === "boolean",
        `Condition for ${step.id} is ${type}, not boolean. Execution is already ordered; omit the condition if the step must always run.`);
    }
    known.set(step.id, step);
  }
}

function assertEvidence(plan, shape) {
  if (!shape || plan.return === undefined) return;
  const steps = new Set(plan.steps.map(step => step.id));
  const reference = value => plain(value) && Object.keys(value).length === 1 && typeof value.$ref === "string" && steps.has(value.$ref.split(".", 1)[0]);
  if (reference(plan.return)) return;
  require(plain(plan.return) && Object.keys(shape).every(field => reference(plan.return[field])),
    "Every requested field must reference a computed tool result");
}

function qualifyRecipeFields(projection, declared) {
  if (!plain(projection) || !plain(declared) || owns(projection, "@")) return projection;
  return Object.fromEntries(Object.entries(projection).map(([field, value]) => {
    const selfReference = plain(value) && Object.keys(value).length === 1 && value["@"] === field;
    return [field, selfReference && owns(declared, field) && typeof declared[field] === "string" ? { "@": "1." + field } : value];
  }));
}

export function compileDraft(draft, { runtime, input = {}, resultShape, requireEvidence = false }) {
  const shape = outputShape(resultShape);
  exact(draft, ["r", "a", "s", "o", "schedule", "unsupported"]);
  if (owns(draft, "o")) draft = { ...draft, o: namedReferenceProjection(draft.o, shape) };
  if (owns(draft, "unsupported")) {
    exact(draft, ["unsupported"]);
    require(typeof draft.unsupported === "string" && draft.unsupported.length > 0 && draft.unsupported.length <= 200, "Invalid unsupported reason");
    throw capabilityError("UNSUPPORTED", draft.unsupported);
  }
  let prepared;
  if (owns(draft, "r")) {
    exact(draft, ["r", "a", "o", "schedule"]);
    const recipe = runtime.recipes().find(item => item.id === draft.r);
    require(recipe, "Unknown recipe");
    exact(draft.a, [...recipe.inputs, ...Object.keys(recipe.defaults ?? {}), ...(recipe.optional ?? [])]);
    require(recipe.inputs.every(key => owns(draft.a, key)), "Recipe bindings are incomplete");
    if (owns(draft, "o")) {
      const bindings = translate({ ...recipe.defaults, ...draft.a }, input);
      const recipePlan = runtime.recipePlan(draft.r, Object.keys(draft.a));
      const projection = qualifyRecipeFields(draft.o, inferResult(recipePlan));
      const built = rewriteRefs(recipePlan, ([root, ...path], ref) => root === "input" ? selectTemplate(bindings, path) : ref);
      const result = built.return ?? { $ref: built.steps.at(-1).id };
      built.return = rewriteRefs(translate(projection, input), ([root, ...path], ref) => {
        require(root === "input" || root === "s1", "Projected recipe references its result as step 1 only");
        return root === "input" ? ref : selectTemplate(result, path);
      });
      runtime.validate(built);
      prepared = { plan: built };
    } else {
      translate(draft.a, input, true);
      prepared = { recipe: draft.r, bindings: draft.a };
    }
  } else {
    exact(draft, ["s", "o", "schedule"]);
    require(Array.isArray(draft.s) && draft.s.length && draft.s.length <= 32, "Expected one to 32 compact steps");
    const steps = draft.s.map((item, index) => {
      require(Array.isArray(item) && item.length >= 2 && item.length <= 4 && plain(item[1]), "Step must be [operation,args,condition?,delay?]");
      const [op, args, condition, delay] = item;
      require(!runtime.recipes().some(recipe => recipe.id === op) || runtime.catalog().some(entry => entry.id === op),
        `Recipe '${op}' is not an operation. Use a top-level recipe object {"r":"${op}","a":{...}} or expand it into primitive steps.`);
      return {
        id: "s" + (index + 1), op, args: translate(args, input),
        ...(condition === undefined || condition === null ? {} : { when: translate(condition, input) }),
        ...(delay === undefined || delay === null ? {} : { afterMs: translate(delay, input) }),
      };
    });
    const plan = { version: 1, steps, ...(owns(draft, "o") ? { return: translate(draft.o, input) } : {}) };
    runtime.validate(plan);
    validateConditions(plan, input);
    prepared = { plan };
  }
  if (owns(draft, "schedule")) {
    require(!shape, "A result shape is supported for immediate workflows only");
    exact(draft.schedule, ["id", "at", "everyMs", "until"]);
    const task = prepared.plan ? { plan: prepared.plan, input } : { recipe: prepared.recipe, input: translate(prepared.bindings, input, true) };
    validateSchedule(runtime, { version: 1, schedules: [{ ...translate(draft.schedule, input, true), ...task }] });
    prepared.schedule = draft.schedule;
  }
  if (shape) {
    const recipe = prepared.recipe ? runtime.recipes().find(item => item.id === prepared.recipe) : null;
    const plan = prepared.plan ?? runtime.recipePlan(prepared.recipe, Object.keys(prepared.bindings));
    const bindings = recipe ? { ...recipe.defaults, ...translate(prepared.bindings, input, true) } : input;
    const declared = inferResult(plan, bindings);
    if (!owns(draft, "o") && compatibleResultShape(shape, declared) && Object.keys(declared).length > Object.keys(shape).length) {
      const last = prepared.recipe ? 1 : plan.steps.length;
      const projection = Object.fromEntries(Object.keys(shape).map(field => [field, { "@": last + "." + field }]));
      return compileDraft({ ...draft, o: projection }, { runtime, input, resultShape: shape, requireEvidence });
    }
    assertResultShape(shape, declared, { partial: true, code: "INVALID_PLAN" });
    if (requireEvidence) assertEvidence(plan, shape);
    prepared.resultShape = shape;
  }
  return prepared;
}

function shape(value, level = 0) {
  if (value === null) return "null";
  if (Array.isArray(value)) return level < 2 && value.length ? [shape(value[0], level + 1)] : "array";
  if (plain(value) && level < 3) return Object.fromEntries(Object.entries(value).filter(([key]) => keyPattern.test(key) && !reserved.has(key))
    .slice(0, 20).map(([key, item]) => [key, shape(item, level + 1)]));
  return typeof value;
}

function instructions(runtime, catalogStyle) {
  const outputs = {
    "files.list": "{files,truncated}", "files.read": "{start,totalLines,text}", "files.search": "{hits,truncated,skipped}",
    "files.excerpt": "{excerpt,totalLines} for an exact line window",
    "files.read_json": "decoded JSON itself, with no text wrapper; use it for JSON files",
    "files.measure_text": "{words:integer,totalLines:integer}; counts Unicode word groups, not raw text",
    "files.fingerprint": "{bytes,sha256}", "files.provenance": "{bytes,sha256,totalLines} from original file", "media.inspect": "metadata with seconds for WAV",
    "data.csv": "{columns,rows}", "data.column": "array", "data.filter": "array", "data.project": "array",
    "stats.describe": "{count,min,max,mean,median,standardDeviation}", "code.inventory": "{count,extensions}",
    "docs.outline": "array of headings", "docs.references": "URL array", "text.lines": "text only",
    "text.measure": "{bytes,lines,words}", "planning.order": "{layers}", "logic.compare": "boolean",
  };
  const recipeOutputs = {
    "repo.inventory": "{counts:{count,extensions},partial}", "repo.triage": "{hits,truncated,skipped}",
    "source.review": "{totalLines,markers}", "source.window": "{excerpt,totalLines} where totalLines counts the whole file",
    "source.word_count": "{words:integer,totalLines:integer} counts words in the first N lines, not the excerpt",
    "artifact.provenance": "{bytes,sha256,totalLines} from one original file", "docs.review": "{headings,urls,totalLines}",
    "docs.references": "URL array", "media.duration": "duration number", "media.inspect": "metadata object",
  };
  const originalCatalog = runtime.catalog({ detail: true }).map(({ id, description, args }) =>
    `${id}(${Object.entries(args).map(([key, rule]) => `${key}${rule.optional ? "?" : ""}:${rule.enum?.join("|") ?? rule.type}`).join(",")})${outputs[id] ? " -> " + outputs[id] : " " + description}`).join("\n");
  const originalRecipes = runtime.recipes().map(({ id, description, inputs, defaults, optional = [] }) =>
    `${id}(${[...inputs, ...Object.entries(defaults ?? {}).map(([key, value]) => `${key}?=${value}`), ...optional.map(key => key + "?")].join(",")}) ${recipeOutputs[id] ? "-> " + recipeOutputs[id] : description}`).join("\n");
  const { catalog, recipes, rules } = catalogStyle === "compact" ? compactCatalog(runtime) : { catalog: originalCatalog, recipes: originalRecipes, rules: "" };
  return `Compile the user request to a local typed workflow. Output ONLY one compact JSON object, no prose.
Prefer an existing recipe if it fits. Recipe format {"r":"csv.summary","a":{"text":{"@":"input.csv"},"field":"score"}}. Optional "o" projects its result as step 1, for example {"r":"media.inspect","a":{"path":{"@":"input.asset"}},"o":{"@":"1.seconds"}}.
When a matching recipe already produces the requested named fields, omit o: its object is returned and any extra known fields are omitted. Do not assign a whole object to a single field or invent aliases. Use files.read_json rather than files.read followed by data.json for a JSON file.
Step format {"s":[["operation",{"argument":"value"},condition,delayMs]],"o":returnProjection}. Omit trailing condition/delay if unnecessary. Use null as condition for unconditional delayed steps. Steps are numbered 1,2,...; {"@":"1.field"} selects earlier results, {"@":"input.field"} selects supplied input. Never use $ref. Entire output of step 1 is {"@":"1"}. Output o is optional (defaults to last step).
Steps already run in order. Never put a prior result in the condition slot just to order execution. A supplied condition must be a Boolean or a Boolean field, never an object, a number or a checksum. files.read.totalLines counts the whole file even when files.read.text contains only a window. Use files.measure_text for numeric word counts; a raw excerpt is never a word count.
Example: {"s":[["math.compute",{"left":{"@":"input.left"},"right":3,"operator":"add"}],["logic.compare",{"left":{"@":"1"},"right":7,"operator":"gte"}],["quality.equal",{"left":true,"right":true},{"@":"2"},10]],"o":{"value":{"@":"1"},"above":{"@":"2"},"verified":{"@":"3"}}}.
Only for scheduling attach "schedule":{"id":"lowercase-id","at":"ISO UTC","everyMs":900000,"until":"ISO UTC"} to the same object as steps or recipe. id and at are required; everyMs and until are optional. These fields can be input references. Do not guess dates. Never call time.wait to implement a schedule.
Use named input fields by reference; only types are visible. A path is not raw text, so read a file only if the request supplies a path. Always pass JSON numbers as numbers and Booleans as true/false. Never invent data or execute commands or network requests. Scalar or array results are not wrapped in an object; use a bare selector in o. If not expressible, output {"unsupported":"brief reason"}. Match the requested output shape exactly.
${rules ? rules + "\n" : ""}Operations:
${catalog}
Recipes:
${recipes}`;
}

async function responseJson(response) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > maxResponse) throw capabilityError("MODEL_RESPONSE_LIMIT", "Model response exceeds its byte limit");
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw capabilityError("MODEL_PROTOCOL", "Model response was not JSON"); }
}

export function createPlanner({ runtime, model, baseUrl = "http://127.0.0.1:11441", fetcher = fetch,
  maxTokens = 800, maxAttempts = 2, timeoutMs = 90_000, cacheEntries = 0, requireEvidence = false, catalogStyle = "full" } = {}) {
  const url = new URL(baseUrl);
  require(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
    url.pathname === "/" && !url.username && !url.password && !url.search && !url.hash, "Planner endpoint must be local HTTP");
  require(runtime?.validate && typeof model === "string" && model.length > 0 &&
    Number.isInteger(maxTokens) && maxTokens >= 48 && maxTokens <= 2048 &&
    Number.isInteger(maxAttempts) && maxAttempts >= 1 && maxAttempts <= 2 &&
    Number.isInteger(timeoutMs) && timeoutMs >= 100 && timeoutMs <= 300_000 &&
    Number.isInteger(cacheEntries) && cacheEntries >= 0 && cacheEntries <= 512, "Invalid planner configuration");
  require(["full", "compact"].includes(catalogStyle), "Invalid catalog style");
  const system = instructions(runtime, catalogStyle), cache = new Map();
  const nativeIds = new Set([...builtinOperations, ...workspaceOperations].map(entry => entry.id));
  const nativeCatalog = runtime.catalog({ detail: true }).filter(entry => nativeIds.has(entry.id));
  const recipeCandidates = runtime.recipes().map(({ id }) => ({ id, shape: inferResult(runtime.recipePlan(id)) }));
  const promptFingerprint = createHash("sha256").update(system).digest("hex");

  return {
    promptSize: Buffer.byteLength(system),
    promptFingerprint,
    async plan(request, { input = {}, signal, resultShape, repairNote = "", attemptLimit = maxAttempts } = {}) {
      require(typeof request === "string" && request.trim() && Buffer.byteLength(request) <= 4096 && plain(input), "Expected a request and a named input object");
      require(typeof repairNote === "string" && repairNote.length <= 240 && Number.isInteger(attemptLimit) && attemptLimit >= 1 && attemptLimit <= maxAttempts,
        "Invalid bounded repair settings");
      require(Buffer.byteLength(JSON.stringify(input)) <= 256 * 1024, "Planner input exceeds 256 KiB");
      const inputShape = JSON.stringify(shape(input));
      require(Buffer.byteLength(inputShape) <= 4096, "Planner input shape exceeds 4 KiB");
      const deadline = AbortSignal.timeout(timeoutMs);
      const active = signal ? AbortSignal.any([signal, deadline]) : deadline;
      const expectedShape = outputShape(resultShape);
      const messages = [{ role: "system", content: system }, { role: "user", content: request + "\nAvailable input shape: " + inputShape +
        describeResultShape(expectedShape) + describeCandidates(expectedShape, recipeCandidates, "Built-in recipes") +
        (requireEvidence && expectedShape ? "\nEach output field must refer to a computed tool result. Use named references, not literal guessed outputs." : "") +
        (repairNote ? "\nThe previous read-only execution rejected the proposed plan: " + repairNote + " Return a revised plan, without guessing operands." : "") }];
      const usage = { prompt: 0, completion: 0, observed: true };
      const started = performance.now();
      const cacheKey = cacheEntries ? createHash("sha256").update(messages[1].content).digest("hex") : null;
      if (cacheKey && cache.has(cacheKey)) {
        const draft = cache.get(cacheKey);
        cache.delete(cacheKey);
        try {
          const prepared = compileDraft(draft, { runtime, input, resultShape: expectedShape, requireEvidence });
          active.throwIfAborted();
          cache.set(cacheKey, draft);
          return { prepared, cached: true, attempts: 0, usage, planMs: performance.now() - started };
        } catch { active.throwIfAborted(); }
      }
      let last, commandFormat, meteredAttempts = 0;
      for (let attempt = 1; attempt <= attemptLimit; attempt++) {
        let response, payload;
        try {
          response = await fetcher(url.origin + "/v1/chat/completions", {
            method: "POST", redirect: "error", signal: active, headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ model, messages, temperature: 0, max_tokens: maxTokens, stream: false,
              strata_mcp: false, chat_template_kwargs: { enable_thinking: false } }),
          });
          payload = await responseJson(response);
        } catch (error) {
          usage.observed = false;
          Object.assign(error, { attempts: attempt, meteredAttempts, usage, planMs: performance.now() - started });
          throw error;
        }
        if (!response.ok) throw capabilityError("MODEL_HTTP", `Local model returned HTTP ${response.status}`);
        const prompt = payload.usage?.prompt_tokens, completion = payload.usage?.completion_tokens;
        if (!Number.isInteger(prompt) || prompt < 0 || !Number.isInteger(completion) || completion < 0) usage.observed = false;
        else { usage.prompt += prompt; usage.completion += completion; meteredAttempts++; }
        const source = payload.choices?.[0]?.message?.content;
        try {
          require(typeof source === "string" && source.length <= 16_384 && payload.choices[0].finish_reason !== "length", "Model did not return a complete workflow");
          const parsed = parseModelCommand(source, { catalog: nativeCatalog });
          const draft = plannerCommand(parsed.command);
          commandFormat = parsed.format;
          const prepared = compileDraft(draft, { runtime, input, resultShape: expectedShape, requireEvidence });
          if (cacheKey) {
            cache.set(cacheKey, draft);
            if (cache.size > cacheEntries) cache.delete(cache.keys().next().value);
          }
          return { prepared, cached: false, attempts: attempt, usage, commandFormat, planMs: performance.now() - started };
        } catch (error) {
          last = error;
          if (error.code === "UNSUPPORTED" || attempt === attemptLimit) {
            Object.assign(error, { attempts: attempt, meteredAttempts, usage, planMs: performance.now() - started });
            throw error;
          }
          messages.push({ role: "assistant", content: "The previous draft did not pass validation." });
          messages.push({ role: "user", content: `The previous workflow failed validation: ${String(error.message).slice(0, 200)}. Recompile the original request as valid compact JSON.` });
        }
      }
      throw last;
    },
    run(prepared, input = {}, options = {}) {
      if (prepared.schedule) throw capabilityError("SCHEDULE_REVIEW_REQUIRED", "Review and apply the schedule from a trusted host");
      const running = prepared.plan ? runtime.run(prepared.plan, { ...options, input }) :
        runtime.runRecipe(prepared.recipe, translate(prepared.bindings, input, true), options);
      return prepared.resultShape ? running.then(response => {
        validateResult(prepared.resultShape, response.result);
        return response;
      }) : running;
    },
    schedule(prepared, input = {}) {
      require(prepared.schedule, "No schedule was proposed");
      const task = prepared.plan ? { plan: prepared.plan, input } : { recipe: prepared.recipe, input: translate(prepared.bindings, input, true) };
      const config = { version: 1, schedules: [{ ...translate(prepared.schedule, input, true), ...task }] };
      validateSchedule(runtime, config);
      return config;
    },
  };
}
