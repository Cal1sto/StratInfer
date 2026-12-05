import { setTimeout as wait } from "node:timers/promises";
import { isWellFormedJsonText } from "./unicode.mjs";

const maxInput = 256 * 1024;
const maxIntermediate = 256 * 1024;
const maxSteps = 32;
const maxDepth = 24;
const idPattern = /^[a-z][a-z0-9_-]{0,47}$/;
const opPattern = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;
const forbidden = new Set(["__proto__", "prototype", "constructor"]);
const has = (object, key) => Object.hasOwn(object, key);
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);

export class WorkflowError extends Error {
  constructor(code, message, step) {
    super(message);
    this.code = code;
    if (step) this.step = step;
  }
}

function require(condition, message, code = "INVALID_WORKFLOW") {
  if (!condition) throw new WorkflowError(code, message);
}

function json(value, depth = 0) {
  require(depth <= maxDepth, "JSON nesting limit exceeded");
  if (value === null || ["boolean", "string"].includes(typeof value) || Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map(item => json(item, depth + 1));
  require(object(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value)), "Expected a JSON value");
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, json(item, depth + 1)]));
}

function limit(value, maximum, code) {
  require(isWellFormedJsonText(value), "Invalid Unicode in JSON; provide Unicode scalar text", "INVALID_UNICODE");
  const bytes = Buffer.byteLength(JSON.stringify(value));
  require(bytes <= maximum, `JSON limit exceeded (${bytes} > ${maximum} bytes); select or page results`, code);
  return bytes;
}

function exact(value, keys, label) {
  require(object(value) && Object.keys(value).every(key => keys.includes(key)), `Invalid ${label} fields`);
}

function walk(template, resolve, literal = false) {
  if (Array.isArray(template)) return template.map(value => walk(value, resolve, literal));
  if (!object(template)) return template;
  if (!literal && has(template, "$literal")) {
    require(Object.keys(template).length === 1, "A literal must contain only $literal");
    return walk(template.$literal, resolve, true);
  }
  if (!literal && has(template, "$ref")) {
    require(Object.keys(template).length === 1 && typeof template.$ref === "string", "A reference must contain only a string $ref");
    const parts = template.$ref.split(".");
    require(parts.length <= 16 && parts.slice(1).every(part => /^[\w-]{1,128}$/.test(part) && !forbidden.has(part)), "Invalid reference path");
    return resolve(parts);
  }
  return Object.fromEntries(Object.entries(template).map(([key, value]) => [key, walk(value, resolve, literal)]));
}

export function validateArgs(args, schema) {
  exact(args, Object.keys(schema), "operation arguments");
  for (const [key, rule] of Object.entries(schema)) {
    if (!has(args, key) && rule.optional) continue;
    validateField(args[key], rule, key, has(args, key));
  }
}

function validateField(value, rule, key, present) {
  const actual = Array.isArray(value) ? "array" : value === null ? "null" : typeof value;
  require(rule.type === "json" ? present : actual === rule.type, `Argument '${key}' must be ${rule.type}`);
  if (rule.type === "number") {
    require(!rule.integer || Number.isInteger(value), `Argument '${key}' must be an integer`);
    require((rule.min === undefined || value >= rule.min) && (rule.max === undefined || value <= rule.max), `Argument '${key}' is out of range`);
  }
  if (["array", "string"].includes(actual) && rule.max !== undefined) require(value.length <= rule.max, `Argument '${key}' is too long`);
  if (rule.enum) require(rule.enum.includes(value), `Argument '${key}' is not an allowed value`);
}

function validateDelay(value) {
  require(Number.isInteger(value) && value >= 0 && value <= 60_000, "afterMs must be an integer from 0 to 60000");
  return value;
}

async function abortable(promise, signal) {
  let abort;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      abort = () => reject(signal.reason);
      if (signal.aborted) abort();
      else signal.addEventListener("abort", abort, { once: true });
    })]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

export function operation(id, description, args, run) {
  return { id, description, args, run };
}

export function createRuntime({ operations, workspace, outputBytes = 16 * 1024, timeoutMs = 10_000 } = {}) {
  require(Number.isInteger(outputBytes) && outputBytes >= 64 && outputBytes <= maxIntermediate, "Invalid output byte limit");
  require(Number.isInteger(timeoutMs) && timeoutMs >= 1 && timeoutMs <= 60_000, "Invalid timeout");
  const registry = new Map();
  for (const entry of operations ?? []) {
    require(typeof entry.id === "string" && opPattern.test(entry.id) && !registry.has(entry.id), "Invalid or duplicate operation");
    require(typeof entry.description === "string" && typeof entry.run === "function", "Invalid operation descriptor");
    registry.set(entry.id, { ...entry, args: json(entry.args) });
  }

  function compile(body) {
    const plan = json(body);
    limit(plan, maxInput, "INPUT_LIMIT");
    exact(plan, ["version", "steps", "return"], "workflow");
    require(plan.version === 1 && Array.isArray(plan.steps) && plan.steps.length > 0 && plan.steps.length <= maxSteps, "Expected version 1 and 1–32 steps");
    const known = new Set(["input"]);
    const check = template => {
      let dynamic = false;
      const value = walk(template, ([id]) => {
        require(known.has(id), `Unknown or forward reference '${id}'`);
        dynamic = true;
        return null;
      });
      return { value, dynamic };
    };
    for (const step of plan.steps) {
      exact(step, ["id", "op", "args", "when", "afterMs"], "step");
      require(typeof step.id === "string" && idPattern.test(step.id) && !known.has(step.id), "Invalid or duplicate step id");
      const entry = registry.get(step.op);
      require(entry, `Unknown operation '${String(step.op).slice(0, 80)}'`, "UNKNOWN_OPERATION");
      exact(step.args ?? {}, Object.keys(entry.args), "operation arguments");
      for (const [key, rule] of Object.entries(entry.args)) require(rule.optional || has(step.args ?? {}, key), `Missing argument '${key}'`);
      for (const [key, value] of Object.entries(step.args ?? {})) {
        const checked = check(value);
        if (!checked.dynamic) validateField(checked.value, entry.args[key], key, true);
      }
      if (has(step, "when")) {
        const condition = check(step.when);
        require(condition.dynamic || typeof condition.value === "boolean", "Step condition must be a boolean");
      }
      if (has(step, "afterMs")) {
        const delay = check(step.afterMs);
        if (!delay.dynamic) validateDelay(delay.value);
      }
      known.add(step.id);
    }
    if (has(plan, "return")) check(plan.return);
    return plan;
  }

  return {
    catalog({ domain, detail = false } = {}) {
      const entries = [...registry.values()].sort((left, right) => left.id.localeCompare(right.id, "en"));
      return entries.filter(entry => !domain || entry.id.startsWith(domain + ".")).map(({ id, description, args }) => detail ? { id, description, args: json(args) } : { id, description });
    },
    validate(plan) {
      return { valid: true, steps: compile(plan).steps.length };
    },
    async run(body, { input = {}, signal, trace = false } = {}) {
      const plan = compile(body);
      const initial = json(input);
      limit(initial, maxInput, "INPUT_LIMIT");
      const deadline = AbortSignal.timeout(timeoutMs);
      const active = signal ? AbortSignal.any([signal, deadline]) : deadline;
      const outputs = new Map([["input", initial]]);
      const events = [];
      const resolve = parts => {
        const [first, ...path] = parts;
        let value = outputs.get(first);
        for (const key of path) {
          require(value !== null && typeof value === "object" && has(value, key), `Missing reference '${parts.join(".")}'`, "BAD_REFERENCE");
          value = value[key];
        }
        return value;
      };
      let retained = 0;
      for (const step of plan.steps) {
        try {
          active.throwIfAborted();
          const when = has(step, "when") ? walk(step.when, resolve) : true;
          require(typeof when === "boolean", "Step condition must resolve to a boolean");
          if (!when) {
            outputs.set(step.id, null);
            if (trace) events.push({ id: step.id, skipped: true });
            continue;
          }
          const entry = registry.get(step.op);
          const args = json(walk(step.args ?? {}, resolve));
          limit(args, maxInput, "INPUT_LIMIT");
          validateArgs(args, entry.args);
          if (has(step, "afterMs")) {
            const delay = validateDelay(walk(step.afterMs, resolve));
            if (delay) await wait(delay, undefined, { signal: active });
          }
          const value = json(await abortable(Promise.resolve().then(() => entry.run(args, { workspace, signal: active })), active));
          active.throwIfAborted();
          const bytes = limit(value, maxIntermediate - retained, "INTERMEDIATE_LIMIT");
          retained += bytes;
          outputs.set(step.id, value);
          if (trace) events.push({ id: step.id, bytes });
        } catch (error) {
          if (active.aborted) throw new WorkflowError(deadline.aborted ? "TIMEOUT" : "CANCELLED", "Workflow interrupted", step.id);
          if (error instanceof WorkflowError) throw new WorkflowError(error.code, error.message, step.id);
          const message = ["ENOENT", "EACCES", "EPERM", "ENOTDIR", "EISDIR"].includes(error?.code)
            ? "Workspace path could not be opened" : String(error?.message ?? error).slice(0, 240);
          throw new WorkflowError("STEP_FAILED", message, step.id);
        }
      }
      const result = has(plan, "return") ? walk(plan.return, resolve) : outputs.get(plan.steps.at(-1).id);
      const response = { ok: true, result, ...(trace ? { trace: events } : {}) };
      limit(response, outputBytes, "OUTPUT_LIMIT");
      return response;
    },
  };
}
