import { performance } from "node:perf_hooks";
import { createHash } from "node:crypto";
import { WorkflowError } from "./runtime.mjs";
import { validateSchedule } from "./scheduler.mjs";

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
  require(plain(value) && Object.keys(value).every(key => fields.includes(key)), "Unexpected planner fields");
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

export function compileDraft(draft, { runtime, input = {} }) {
  exact(draft, ["r", "a", "s", "o", "schedule", "unsupported"]);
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
    exact(draft.a, [...recipe.inputs, ...Object.keys(recipe.defaults ?? {})]);
    require(recipe.inputs.every(key => owns(draft.a, key)), "Recipe bindings are incomplete");
    if (owns(draft, "o")) {
      const bindings = translate({ ...recipe.defaults, ...draft.a }, input);
      const built = rewriteRefs(runtime.recipePlan(draft.r), ([root, ...path], ref) => root === "input" ? selectTemplate(bindings, path) : ref);
      const result = built.return ?? { $ref: built.steps.at(-1).id };
      built.return = rewriteRefs(translate(draft.o, input), ([root, ...path], ref) => {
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
      return {
        id: "s" + (index + 1), op, args: translate(args, input),
        ...(condition === undefined || condition === null ? {} : { when: translate(condition, input) }),
        ...(delay === undefined ? {} : { afterMs: translate(delay, input) }),
      };
    });
    const plan = { version: 1, steps, ...(owns(draft, "o") ? { return: translate(draft.o, input) } : {}) };
    runtime.validate(plan);
    prepared = { plan };
  }
  if (owns(draft, "schedule")) {
    exact(draft.schedule, ["id", "at", "everyMs", "until"]);
    const task = prepared.plan ? { plan: prepared.plan, input } : { recipe: prepared.recipe, input: translate(prepared.bindings, input, true) };
    validateSchedule(runtime, { version: 1, schedules: [{ ...translate(draft.schedule, input, true), ...task }] });
    prepared.schedule = draft.schedule;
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

function instructions(runtime) {
  const outputs = {
    "files.list": "{files,truncated}", "files.read": "{start,totalLines,text}", "files.search": "{hits,truncated,skipped}",
    "files.fingerprint": "{bytes,sha256}", "media.inspect": "metadata with seconds for WAV",
    "data.csv": "{columns,rows}", "data.column": "array", "data.filter": "array", "data.project": "array",
    "stats.describe": "{count,min,max,mean,median,standardDeviation}", "code.inventory": "{count,extensions}",
    "docs.outline": "array of headings", "docs.references": "URL array", "text.lines": "text only",
    "text.measure": "{bytes,lines,words}", "planning.order": "{layers}", "logic.compare": "boolean",
  };
  const recipeOutputs = {
    "repo.inventory": "{counts:{count,extensions},partial}", "repo.triage": "{hits,truncated,skipped}",
    "source.review": "{totalLines,markers}", "docs.review": "{headings,urls,totalLines}",
    "docs.references": "URL array", "media.duration": "duration number", "media.inspect": "metadata object",
  };
  const catalog = runtime.catalog({ detail: true }).map(({ id, description, args }) =>
    `${id}(${Object.entries(args).map(([key, rule]) => `${key}${rule.optional ? "?" : ""}:${rule.enum?.join("|") ?? rule.type}`).join(",")})${outputs[id] ? " -> " + outputs[id] : " " + description}`).join("\n");
  const recipes = runtime.recipes().map(({ id, description, inputs, defaults }) =>
    `${id}(${[...inputs, ...Object.entries(defaults ?? {}).map(([key, value]) => `${key}?=${value}`)].join(",")}) ${recipeOutputs[id] ? "-> " + recipeOutputs[id] : description}`).join("\n");
  return `Compile the user request to a local typed workflow. Output ONLY one compact JSON object, no prose.
Prefer an existing recipe if it fits. Recipe format {"r":"csv.summary","a":{"text":{"@":"input.csv"},"field":"score"}}. Optional "o" projects its result as step 1, for example {"r":"media.inspect","a":{"path":{"@":"input.asset"}},"o":{"@":"1.seconds"}}.
Step format {"s":[["operation",{"argument":"value"},condition,delayMs]],"o":returnProjection}. Omit trailing condition/delay if unnecessary. Use null as condition for unconditional delayed steps. Steps are numbered 1,2,...; {"@":"1.field"} selects earlier results, {"@":"input.field"} selects supplied input. Never use $ref. Entire output of step 1 is {"@":"1"}. Output o is optional (defaults to last step).
Example: {"s":[["math.compute",{"left":{"@":"input.left"},"right":3,"operator":"add"}],["logic.compare",{"left":{"@":"1"},"right":7,"operator":"gte"}],["quality.equal",{"left":true,"right":true},{"@":"2"},10]],"o":{"value":{"@":"1"},"above":{"@":"2"},"verified":{"@":"3"}}}.
Only for scheduling attach "schedule":{"id":"lowercase-id","at":"ISO UTC","everyMs":900000,"until":"ISO UTC"} to the same object as steps or recipe. id and at are required; everyMs and until are optional. These fields can be input references. Do not guess dates. Never call time.wait to implement a schedule.
Use named input fields by reference; only types are visible. A path is not raw text, so read a file only if the request supplies a path. Always pass JSON numbers as numbers and Booleans as true/false. Never invent data or execute commands or network requests. Scalar or array results are not wrapped in an object; use a bare selector in o. If not expressible, output {"unsupported":"brief reason"}. Match the requested output shape exactly.
Operations:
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
  maxTokens = 800, maxAttempts = 2, timeoutMs = 90_000, cacheEntries = 0 } = {}) {
  const url = new URL(baseUrl);
  require(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
    url.pathname === "/" && !url.username && !url.password && !url.search && !url.hash, "Planner endpoint must be local HTTP");
  require(runtime?.validate && typeof model === "string" && model.length > 0 &&
    Number.isInteger(maxTokens) && maxTokens >= 48 && maxTokens <= 2048 &&
    Number.isInteger(maxAttempts) && maxAttempts >= 1 && maxAttempts <= 2 &&
    Number.isInteger(timeoutMs) && timeoutMs >= 100 && timeoutMs <= 300_000 &&
    Number.isInteger(cacheEntries) && cacheEntries >= 0 && cacheEntries <= 512, "Invalid planner configuration");
  const system = instructions(runtime), cache = new Map();
  const promptFingerprint = createHash("sha256").update(system).digest("hex");

  return {
    promptSize: Buffer.byteLength(system),
    promptFingerprint,
    async plan(request, { input = {}, signal } = {}) {
      require(typeof request === "string" && request.trim() && Buffer.byteLength(request) <= 4096 && plain(input), "Expected a request and a named input object");
      require(Buffer.byteLength(JSON.stringify(input)) <= 256 * 1024, "Planner input exceeds 256 KiB");
      const inputShape = JSON.stringify(shape(input));
      require(Buffer.byteLength(inputShape) <= 4096, "Planner input shape exceeds 4 KiB");
      const deadline = AbortSignal.timeout(timeoutMs);
      const active = signal ? AbortSignal.any([signal, deadline]) : deadline;
      const messages = [{ role: "system", content: system }, { role: "user", content: request + "\nAvailable input shape: " + inputShape }];
      const usage = { prompt: 0, completion: 0, observed: true };
      const started = performance.now();
      const cacheKey = cacheEntries ? createHash("sha256").update(messages[1].content).digest("hex") : null;
      if (cacheKey && cache.has(cacheKey)) {
        const draft = cache.get(cacheKey);
        cache.delete(cacheKey);
        try {
          const prepared = compileDraft(draft, { runtime, input });
          active.throwIfAborted();
          cache.set(cacheKey, draft);
          return { prepared, cached: true, attempts: 0, usage, planMs: performance.now() - started };
        } catch { active.throwIfAborted(); }
      }
      let last;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const response = await fetcher(url.origin + "/v1/chat/completions", {
          method: "POST", redirect: "error", signal: active, headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model, messages, temperature: 0, max_tokens: maxTokens, stream: false,
            strata_mcp: false, chat_template_kwargs: { enable_thinking: false } }),
        });
        const payload = await responseJson(response);
        if (!response.ok) throw capabilityError("MODEL_HTTP", `Local model returned HTTP ${response.status}`);
        const prompt = payload.usage?.prompt_tokens, completion = payload.usage?.completion_tokens;
        if (!Number.isInteger(prompt) || prompt < 0 || !Number.isInteger(completion) || completion < 0) usage.observed = false;
        else { usage.prompt += prompt; usage.completion += completion; }
        const source = payload.choices?.[0]?.message?.content;
        try {
          require(typeof source === "string" && source.length <= 16_384 && payload.choices[0].finish_reason !== "length", "Model did not return a complete workflow");
          let draft;
          try { draft = JSON.parse(source.trim()); }
          catch { throw capabilityError("INVALID_PLAN", "Return a bare, valid JSON object"); }
          const prepared = compileDraft(draft, { runtime, input });
          if (cacheKey) {
            cache.set(cacheKey, draft);
            if (cache.size > cacheEntries) cache.delete(cache.keys().next().value);
          }
          return { prepared, cached: false, attempts: attempt, usage, planMs: performance.now() - started };
        } catch (error) {
          last = error;
          if (error.code === "UNSUPPORTED" || attempt === maxAttempts) {
            Object.assign(error, { attempts: attempt, usage, planMs: performance.now() - started });
            throw error;
          }
          if (typeof source === "string" && source.trim()) messages.push({ role: "assistant", content: source.slice(0, 1500) });
          messages.push({ role: "user", content: `The previous workflow failed validation: ${String(error.message).slice(0, 200)}. Recompile the original request as valid compact JSON.` });
        }
      }
      throw last;
    },
    run(prepared, input = {}, options = {}) {
      if (prepared.schedule) throw capabilityError("SCHEDULE_REVIEW_REQUIRED", "Review and apply the schedule from a trusted host");
      if (prepared.plan) return runtime.run(prepared.plan, { ...options, input });
      return runtime.runRecipe(prepared.recipe, translate(prepared.bindings, input, true), options);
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
