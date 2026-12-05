import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { setTimeout as wait } from "node:timers/promises";
import { operation } from "./runtime.mjs";
import { countWords, sliceScalars } from "./unicode.mjs";
import { domainOperations } from "./domain-operations.mjs";

const text = { type: "string", max: 128 * 1024 };
const field = { type: "string", max: 96 };
const records = { type: "array", max: 2000 };
const value = { type: "json" };
const number = { type: "number" };
const integer = (min, max, optional = false) => ({ ...number, min, max, optional, integer: true });
const choice = (...values) => ({ type: "string", enum: values });
const has = (object, key) => Object.hasOwn(object, key);
const lineSplit = source => source.split(/\r?\n/);

function cell(row, key) {
  if (!row || typeof row !== "object" || Array.isArray(row) || !has(row, key)) throw Error(`Missing field '${key}'`);
  return row[key];
}

function scalars(values) {
  if (values.some(item => item !== null && !["number", "boolean", "string"].includes(typeof item))) throw Error("Expected scalar values");
  return values;
}

function numbers(values) {
  if (values.some(item => !Number.isFinite(item))) throw Error("Expected finite numbers");
  return values;
}

function booleans(values) {
  if (!values.length || values.some(item => typeof item !== "boolean")) throw Error("Expected a nonempty list of Boolean values");
  return values;
}

function csv(source, separator, maximum) {
  const rows = [];
  let row = [], current = "", quoted = false, closed = false;
  const push = () => {
    row.push(current);
    if (row.length > 64) throw Error("CSV allows at most 64 columns");
    current = "";
    closed = false;
  };
  const end = () => {
    push();
    rows.push(row);
    if (rows.length > maximum + 1) throw Error("CSV row limit exceeded");
    row = [];
  };
  for (let index = 0; index < source.length; index++) {
    const character = source[index];
    if (quoted) {
      if (character !== '"') current += character;
      else if (source[index + 1] === '"') { current += '"'; index++; }
      else { quoted = false; closed = true; }
    } else if (character === separator) {
      push();
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && source[index + 1] === "\n") index++;
      end();
    } else if (character === '"' && !current && !closed) {
      quoted = true;
    } else if (character === '"' || closed) {
      throw Error("Invalid CSV quoting");
    } else current += character;
  }
  if (quoted) throw Error("Unclosed CSV quote");
  if (current || closed || row.length) end();
  const columns = rows.shift();
  if (!columns || columns.some(key => !key || key.length > 96) || new Set(columns).size !== columns.length) throw Error("CSV needs unique nonempty headers");
  return { columns, rows: rows.map(cells => {
    if (cells.length !== columns.length) throw Error("CSV row width differs from header");
    return Object.fromEntries(columns.map((key, index) => [key, cells[index]]));
  }) };
}

function outline(source) {
  const headings = [];
  let fence = null;
  for (const [index, line] of lineSplit(source).entries()) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
      continue;
    }
    if (fence) continue;
    const heading = /^ {0,3}(#{1,6})[ \t]+(.+?)\s*$/.exec(line);
    if (heading) headings.push({ line: index + 1, level: heading[1].length, title: sliceScalars(heading[2].replace(/\s+#+$/, ""), 0, 240) });
    if (headings.length >= 100) break;
  }
  return headings;
}

function summarize(values) {
  numbers(values);
  if (!values.length) throw Error("At least one observation is required");
  let mean = 0, sumOfSquares = 0;
  for (const [index, item] of values.entries()) {
    const delta = item - mean;
    mean += delta / (index + 1);
    sumOfSquares += delta * (item - mean);
  }
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[middle] : sorted[middle - 1] / 2 + sorted[middle] / 2;
  return { count: values.length, min: sorted[0], max: sorted.at(-1), mean, median, standardDeviation: Math.sqrt(Math.max(0, sumOfSquares / values.length)) };
}

const scales = new Map(Object.entries({
  mm: ["length", 0.001], cm: ["length", 0.01], m: ["length", 1], km: ["length", 1000], in: ["length", 0.0254], ft: ["length", 0.3048], mi: ["length", 1609.344],
  g: ["mass", 0.001], kg: ["mass", 1], lb: ["mass", 0.45359237],
  ms: ["time", 0.001], s: ["time", 1], min: ["time", 60], h: ["time", 3600],
  B: ["storage", 1], kB: ["storage", 1000], MB: ["storage", 1e6], GB: ["storage", 1e9], KiB: ["storage", 1024], MiB: ["storage", 1024 ** 2], GiB: ["storage", 1024 ** 3],
}));
const unitAliases = new Map(Object.entries({
  second: "s", seconds: "s", seconde: "s", secondes: "s", sec: "s",
  minute: "min", minutes: "min", mins: "min", hour: "h", hours: "h", heure: "h", heures: "h",
  millisecond: "ms", milliseconds: "ms", milliseconde: "ms", millisecondes: "ms",
  metre: "m", metres: "m", meter: "m", meters: "m", kilometre: "km", kilometer: "km", kilometers: "km",
  gram: "g", grams: "g", kilogram: "kg", kilograms: "kg", pound: "lb", pounds: "lb",
  octet: "B", octets: "B", byte: "B", bytes: "B", mio: "MiB", gio: "GiB", kio: "KiB",
}));
const unit = key => scales.get(key) ?? scales.get(unitAliases.get(key.trim().toLowerCase()));

export const builtinOperations = [
  operation("text.measure", "Count words, lines and UTF-8 bytes", { text }, ({ text: source }) => ({
    bytes: Buffer.byteLength(source), lines: source ? lineSplit(source).length : 0, words: countWords(source),
  })),
  operation("text.lines", "Select a line range from text", { text, start: integer(1, 200_000), count: integer(1, 1000) }, ({ text: source, start, count }) => lineSplit(source).slice(start - 1, start - 1 + count).join("\n")),
  operation("text.replace", "Replace a literal in memory; never edits a file", { text, find: field, replacement: text }, ({ text: source, find, replacement }) => {
    if (!find) throw Error("Expected a nonempty literal");
    const count = source.split(find).length - 1;
    if (source.length + count * Math.max(0, replacement.length - find.length) > text.max) throw Error("Replacement exceeds the text limit");
    return source.replaceAll(find, () => replacement);
  }),
  operation("text.compare", "Report the first differing line in two strings", { left: text, right: text }, ({ left, right }) => {
    const leftLines = lineSplit(left), rightLines = lineSplit(right);
    const index = Array.from({ length: Math.max(leftLines.length, rightLines.length) }, (_, offset) => offset).find(offset => leftLines[offset] !== rightLines[offset]);
    return { equal: index === undefined, firstDifference: index === undefined ? null : index + 1, leftLines: leftLines.length, rightLines: rightLines.length };
  }),
  operation("docs.outline", "Extract Markdown ATX headings outside fenced blocks", { text }, ({ text: source }) => outline(source)),
  operation("docs.references", "Extract at most 60 distinct HTTP(S) URLs; no fetch", { text }, ({ text: source }) => [...new Set((source.match(/https?:\/\/[^\s<>"')\]}]+/gu) ?? []).map(url => sliceScalars(url.replace(/[.,;:!?]+$/, ""), 0, 512)))].slice(0, 60)),
  operation("code.todos", "Find TODO, FIXME and HACK markers in source text", { text }, ({ text: source }) => lineSplit(source).flatMap((line, index) => /\b(?:TODO|FIXME|HACK)\b/.test(line) ? [{ line: index + 1, text: sliceScalars(line.trim(), 0, 240) }] : []).slice(0, 80)),
  operation("code.inventory", "Count file extensions from a file inventory", { files: records }, ({ files }) => {
    const counts = new Map();
    for (const path of files) {
      if (typeof path !== "string") throw Error("Expected file paths");
      const extension = /\.([a-z0-9]{1,16})$/i.exec(path)?.[1].toLowerCase() ?? "(none)";
      counts.set(extension, (counts.get(extension) ?? 0) + 1);
    }
    return { count: files.length, extensions: Object.fromEntries([...counts].sort(([left], [right]) => left.localeCompare(right, "en"))) };
  }),
  operation("data.json", "Parse JSON text", { text }, ({ text: source }) => JSON.parse(source)),
  operation("data.csv", "Parse delimited rows with quoted fields and a header", { text, separator: { ...choice(",", ";", "\t"), optional: true }, limit: integer(1, 2000, true) }, ({ text: source, separator = ",", limit = 500 }) => csv(source, separator, limit)),
  operation("data.column", "Extract one field; optionally convert strict numeric cells", { rows: records, field, numeric: { type: "boolean", optional: true } }, ({ rows, field: key, numeric }) => rows.map(row => {
    const item = cell(row, key);
    if (!numeric) return item;
    if (typeof item === "number") return item;
    if (typeof item !== "string" || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(item.trim()) || !Number.isFinite(Number(item))) throw Error("Expected a numeric cell");
    return Number(item);
  })),
  operation("data.project", "Keep selected fields from rows", { rows: records, fields: { type: "array", max: 32 } }, ({ rows, fields }) => {
    if (fields.some(key => typeof key !== "string" || key.length > 96)) throw Error("Expected field names");
    return rows.map(row => Object.fromEntries(fields.map(key => [key, cell(row, key)])));
  }),
  operation("data.filter", "Keep rows whose selected field equals a JSON value", { rows: records, field, equals: value }, ({ rows, field: key, equals }) => rows.filter(row => has(row ?? {}, key) && isDeepStrictEqual(cell(row, key), equals))),
  operation("data.frequency", "Count distinct scalar values without returning rows", { values: records }, ({ values }) => {
    const counts = new Map();
    for (const item of scalars(values)) counts.set(item, (counts.get(item) ?? 0) + 1);
    return [...counts].map(([key, count]) => ({ value: key, count })).sort((left, right) => right.count - left.count);
  }),
  operation("stats.describe", "Count, range, mean, median and population standard deviation", { values: records }, ({ values }) => summarize(values)),
  operation("math.compute", "Evaluate bounded explicit arithmetic; no expression execution", { left: number, right: number, operator: choice("add", "subtract", "multiply", "divide", "power") }, ({ left, right, operator }) => {
    const result = ({ add: () => left + right, subtract: () => left - right, multiply: () => left * right, divide: () => left / right, power: () => left ** right })[operator]();
    if (!Number.isFinite(result)) throw Error("Arithmetic result is not finite");
    return result;
  }),
  operation("math.convert", "Convert length, mass, time or decimal/binary storage units", { value: number, from: field, to: field }, ({ value: amount, from, to }) => {
    const source = unit(from), target = unit(to);
    if (!source || !target || source[0] !== target[0]) throw Error("Unknown or incompatible units");
    return amount * (source[1] / target[1]);
  }),
  operation("time.delta", "Difference in seconds between two ISO UTC timestamps", { start: field, end: field }, ({ start, end }) => {
    const parse = stamp => {
      if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(stamp)) throw Error("Expected ISO UTC timestamps");
      const date = new Date(stamp);
      if (!Number.isFinite(date.getTime()) || date.toISOString() !== (stamp.includes(".") ? stamp : stamp.replace("Z", ".000Z"))) throw Error("Invalid UTC date");
      return date.getTime();
    };
    return (parse(end) - parse(start)) / 1000;
  }),
  operation("time.wait", "Wait for a bounded, cancellable delay", { milliseconds: integer(0, 60_000) }, async ({ milliseconds }, { signal }) => {
    if (milliseconds) await wait(milliseconds, undefined, { signal });
    return true;
  }),
  operation("logic.compare", "Compare exact JSON values or order finite numbers", { left: value, right: value, operator: choice("eq", "ne", "lt", "lte", "gt", "gte") }, ({ left, right, operator }) => {
    if (operator === "eq" || operator === "ne") return isDeepStrictEqual(left, right) === (operator === "eq");
    numbers([left, right]);
    return { lt: left < right, lte: left <= right, gt: left > right, gte: left >= right }[operator];
  }),
  operation("logic.all", "True if all Boolean conditions hold", { values: records }, ({ values }) => booleans(values).every(Boolean)),
  operation("logic.any", "True if at least one Boolean condition holds", { values: records }, ({ values }) => booleans(values).some(Boolean)),
  operation("logic.not", "Invert a Boolean condition for an alternate branch", { value: { type: "boolean" } }, ({ value: input }) => !input),
  operation("integrity.sha256", "Compute SHA-256 of UTF-8 text", { text }, ({ text: source }) => createHash("sha256").update(source).digest("hex")),
  operation("planning.order", "Order up to 256 tasks in dependency-ready layers", { tasks: { type: "array", max: 256 } }, ({ tasks }) => {
    const pending = new Map();
    for (const task of tasks) {
      const id = cell(task, "id"), dependencies = cell(task, "dependsOn");
      if (typeof id !== "string" || !/^[\w-]{1,64}$/.test(id) || pending.has(id) ||
          !Array.isArray(dependencies) || dependencies.length > 256 || dependencies.some(item => typeof item !== "string")) throw Error("Invalid task or dependencies");
      pending.set(id, new Set(dependencies));
    }
    for (const dependencies of pending.values()) for (const id of dependencies) {
      if (!pending.has(id)) throw Error(`Unknown dependency '${id.slice(0, 64)}'`);
    }
    const layers = [];
    while (pending.size) {
      const layer = [...pending].filter(([, dependencies]) => !dependencies.size).map(([id]) => id);
      if (!layer.length) throw Error("Task dependencies contain a cycle");
      layers.push(layer);
      for (const id of layer) pending.delete(id);
      for (const dependencies of pending.values()) for (const id of layer) dependencies.delete(id);
    }
    return { layers };
  }),
  operation("quality.binary", "Calculate binary validation metrics from expected and predicted labels", { expected: records, predicted: records }, ({ expected, predicted }) => {
    if (!expected.length || expected.length !== predicted.length || [...expected, ...predicted].some(item => typeof item !== "boolean")) throw Error("Expected nonempty, equal-length Boolean labels");
    const matrix = { truePositive: 0, falsePositive: 0, trueNegative: 0, falseNegative: 0 };
    for (const [index, actual] of expected.entries()) {
      if (predicted[index]) matrix[actual ? "truePositive" : "falsePositive"]++;
      else matrix[actual ? "falseNegative" : "trueNegative"]++;
    }
    const { truePositive, falsePositive, trueNegative, falseNegative } = matrix;
    const ratio = (numerator, denominator) => denominator ? numerator / denominator : null;
    return { ...matrix, accuracy: (truePositive + trueNegative) / expected.length,
      precision: ratio(truePositive, truePositive + falsePositive), recall: ratio(truePositive, truePositive + falseNegative),
      f1: ratio(2 * truePositive, 2 * truePositive + falsePositive + falseNegative) };
  }),
  operation("quality.equal", "Compare JSON values for exact structural equality", { left: value, right: value }, ({ left, right }) => isDeepStrictEqual(left, right)),
  operation("quality.require", "Stop the workflow unless the condition holds", { condition: { type: "boolean" }, message: field }, ({ condition, message }) => {
    if (!condition) throw Error(message);
    return true;
  }),
  ...domainOperations,
];
