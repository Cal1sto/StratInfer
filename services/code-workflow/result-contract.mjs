import { WorkflowError } from "./runtime.mjs";

const types = new Set(["string", "number", "integer", "boolean", "array", "object", "null"]);
const excluded = new Set(["__proto__", "prototype", "constructor"]);
const plain = value => value !== null && typeof value === "object" && !Array.isArray(value);

export function outputShape(shape) {
  if (shape === undefined) return;
  if (!plain(shape)) throw new WorkflowError("INVALID_OUTPUT_SHAPE", "Expected a field-to-type object");
  const fields = Object.entries(shape);
  if (!fields.length || fields.length > 32 || fields.some(([field, type]) =>
    !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(field) || excluded.has(field) || !types.has(type))) {
    throw new WorkflowError("INVALID_OUTPUT_SHAPE", "Invalid output fields or types");
  }
  return Object.fromEntries(fields.sort(([left], [right]) => left.localeCompare(right, "en")));
}

export function valueType(value) {
  return value === null ? "null" : Array.isArray(value) ? "array" : Number.isInteger(value) ? "integer" : typeof value;
}

export function assertResultShape(shape, inferred, { partial = false, code = "INVALID_OUTPUT" } = {}) {
  if (!shape || (partial && inferred === undefined)) return;
  if (!plain(inferred)) throw new WorkflowError(code, "Expected a result object with fields: " + Object.keys(shape).join(", "));
  const missing = Object.keys(shape).filter(field => !Object.hasOwn(inferred, field));
  const extras = Object.keys(inferred).filter(field => !Object.hasOwn(shape, field));
  if (missing.length || extras.length) {
    throw new WorkflowError(code, `Output fields must match exactly (missing: ${missing.join(", ") || "none"}; extra: ${extras.join(", ") || "none"})`);
  }
  for (const [field, expected] of Object.entries(shape)) {
    const actual = inferred[field];
    if (partial && (actual === undefined || (actual === "number" && expected === "integer"))) continue;
    if (actual !== expected && !(actual === "integer" && expected === "number")) {
      throw new WorkflowError(code, `Output field '${field}' must be ${expected}, not ${actual}`);
    }
  }
}

export function validateResult(shape, result) {
  const inferred = plain(result) ? Object.fromEntries(Object.entries(result).map(([field, value]) => [field, valueType(value)])) : valueType(result);
  assertResultShape(shape, inferred);
}

export function compatibleResultShape(requested, declared) {
  if (!requested || !plain(declared)) return false;
  return Object.entries(requested).every(([name, expected]) => Object.hasOwn(declared, name) &&
    (declared[name] === expected || (declared[name] === "integer" && expected === "number")));
}

export function selectResultFields(shape, source) {
  if (!shape) return source;
  if (!plain(source)) {
    validateResult(shape, source);
    return source;
  }
  const selected = Object.fromEntries(Object.keys(shape).filter(field => Object.hasOwn(source, field)).map(field => [field, source[field]]));
  validateResult(shape, selected);
  return selected;
}

export function describeCandidates(shape, candidates, label) {
  const named = candidates.filter(item => compatibleResultShape(shape, item.shape))
    .sort((left, right) => Object.keys(left.shape).length - Object.keys(right.shape).length ||
      (left.priority ?? 0) - (right.priority ?? 0) || left.id.localeCompare(right.id, "en"))
    .slice(0, 4);
  return named.length ? "\n" + label + " with compatible named fields (use only if the task matches): " +
    named.map(item => item.id + " -> " + JSON.stringify(item.shape)).join("; ") : "";
}

export function describeResultShape(shape) {
  return shape ? "\nRequired result fields and types (no aliases; compute values with tools): " + JSON.stringify(shape) : "";
}
