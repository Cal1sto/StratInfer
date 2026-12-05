import { valueType } from "../result-contract.mjs";

const fieldPattern = /^[a-zA-Z0-9_-]{1,100}$/;
const excluded = new Set(["__proto__", "prototype", "constructor"]);
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);

export function referenceSummary(value, depth = 0) {
  if (Array.isArray(value)) return { type: "array", length: value.length };
  if (record(value) && depth < 1) return Object.fromEntries(Object.entries(value)
    .filter(([name]) => fieldPattern.test(name) && !excluded.has(name)).slice(0, 24)
    .map(([name, item]) => [name, referenceSummary(item, depth + 1)]));
  const type = valueType(value);
  return type === "string" && value.length > 100 ? { type, length: value.length } : type;
}

export function inspectionWindow(value, offset = 0) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 200_000) throw Error("inspect offset must be a nonnegative integer up to 200000");
  let items, total;
  if (typeof value === "string") {
    const characters = Array.from(value);
    items = characters.slice(offset, offset + 320).join("");
    total = characters.length;
  } else if (Array.isArray(value)) {
    items = value.slice(offset, offset + 4);
    total = value.length;
  } else if (record(value)) {
    items = Object.entries(value).slice(offset, offset + 4);
    total = Object.keys(value).length;
  } else return { value, offset: 0, total: 1 };
  const view = JSON.stringify({ items, offset, total });
  if (Buffer.byteLength(view) <= 1800) return JSON.parse(view);
  return { offset, total, shape: referenceSummary(value), note: "Inspect a narrower referenced field or array entry" };
}
