import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { domainPlan, profileFor } from "../domain-contracts.mjs";
import { readPrefix } from "../workspace.mjs";
import { isWellFormedJsonText } from "../unicode.mjs";
import { outputShape, validateResult, valueType } from "../result-contract.mjs";

const reference = path => ({ $ref: path });
const step = (id, op, args) => ({ id, op, args });
const file = (range = {}) => step("file", "files.read", { path: reference("input.path"), ...range });
const definitions = {
  documentation: {
    steps: [file({ lines: 600 }), step("headings", "docs.outline", { text: reference("file.text") }),
      step("urls", "docs.references", { text: reference("file.text") })],
    return: { headings: reference("headings"), urls: reference("urls"), totalLines: reference("file.totalLines") },
  },
  maintenance: {
    steps: [file({ lines: 600 }), step("markers", "code.todos", { text: reference("file.text") })],
    return: { markers: reference("markers"), totalLines: reference("file.totalLines") },
  },
  "observed-json": {
    steps: [file({ lines: 600 }), step("parsed", "data.json", { text: reference("file.text") }),
      step("statistics", "stats.describe", { values: reference("parsed") })],
    return: { count: reference("statistics.count"), min: reference("statistics.min"), max: reference("statistics.max") },
  },
  "source-navigation": {
    steps: [file({ start: 5, lines: 8 })],
    return: { excerpt: reference("file.text"), totalLines: reference("file.totalLines") },
  },
  "artifact-integrity": {
    steps: [file({ lines: 1 }), step("digest", "files.fingerprint", { path: reference("input.path") })],
    return: { bytes: reference("digest.bytes"), sha256: reference("digest.sha256"), totalLines: reference("file.totalLines") },
  },
  "text-accounting": {
    steps: [file({ lines: 600 }), step("count", "text.measure", { text: reference("file.text") })],
    return: { words: reference("count.words"), totalLines: reference("file.totalLines") },
  },
};

export function referencePlan(family) {
  const profile = profileFor(family);
  if (profile) return domainPlan(profile);
  assert(Object.hasOwn(definitions, family), "No reference contract for family");
  return { version: 1, ...structuredClone(definitions[family]) };
}

const resultShapes = Object.fromEntries(Object.entries({
  documentation: { headings: "array", urls: "array", totalLines: "integer" },
  maintenance: { markers: "array", totalLines: "integer" },
  "observed-json": { count: "integer", min: "number", max: "number" },
  "source-navigation": { excerpt: "string", totalLines: "integer" },
  "artifact-integrity": { bytes: "integer", sha256: "string", totalLines: "integer" },
  "text-accounting": { words: "integer", totalLines: "integer" },
}).map(([family, shape]) => [family, Object.freeze(outputShape(shape))]));

export function resultShape(family) {
  const profile = profileFor(family);
  if (profile) return outputShape(profile.shape);
  assert(Object.hasOwn(resultShapes, family), "No result shape for family");
  return resultShapes[family];
}

const digest = value => createHash("sha256").update(value).digest("hex");
const hashFile = async file => digest(await readFile(new URL(file, import.meta.url)));
export async function suiteFingerprint() {
  const files = ["../runtime.mjs", "../index.mjs", "../planner.mjs", "../catalog.mjs", "../compact-catalog.mjs", "../workspace.mjs", "../unicode.mjs", "../result-contract.mjs", "../command-protocol.mjs",
    "../domain-operations.mjs", "../domain-contracts.mjs", "./qualification.mjs", "./preflight.mjs", "./primitives.mjs",
    "./mcp-client.py", "./mcp-server.mjs", "./mcp-transport.mjs", "./run.mjs", "./tool-feedback.mjs"];
  return digest(JSON.stringify(await Promise.all(files.map(async name => [name, await hashFile(name)]))));
}

export async function loadCorpus({ manifest, workspace, limit }) {
  const encoded = await readFile(manifest, "utf8");
  const all = encoded.trimEnd().split(/\r?\n/).map(line => JSON.parse(line));
  const cases = limit === undefined ? all : all.slice(0, limit);
  assert(cases.length > 0 && cases.length <= 1000 && (limit === undefined || cases.length === limit), "Incorrect selected corpus size");
  assert.equal(new Set(cases.map(item => item.id)).size, cases.length, "Duplicate case IDs");
  assert.equal(new Set(cases.map(item => item.provenance?.sha256)).size, cases.length, "Duplicate artifact contents");
  const domain = profileFor(cases[0].family)?.domain ?? "coding";
  const snapshots = new Map(), anchors = new Set();
  for (const item of cases) {
    const source = item.provenance;
    const profile = profileFor(item.family);
    assert.equal(profile?.domain ?? "coding", domain, "Cannot mix domains in one benchmark");
    assert(source && /^[a-z][a-z0-9-]{0,39}$/.test(source.source) && /^[a-f0-9]{64}$/.test(source.sha256), "Invalid source identity");
    if (profile) {
      assert(source.kind === "public-snapshot" && /^[a-f0-9]{64}$/.test(source.revision) && typeof source.record === "string" &&
        source.record.length > 0 && source.record.length <= 160 && Array.isArray(source.records) && source.records.length > 0 &&
        source.records.length <= 128 && source.records.includes(source.record) && new Set(source.records).size === source.records.length &&
        source.records.every(record => typeof record === "string" && record.length > 0 && record.length <= 160), "Invalid snapshot case identity");
      assert(!anchors.has(source.record), "Duplicate primary public record");
      anchors.add(source.record);
      if (!snapshots.has(source.revision)) {
        const root = dirname(manifest);
        const seal = JSON.parse(await readFile(join(root, "snapshot.json"), "utf8"));
        const files = Object.entries(seal.files ?? {}).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
        assert(seal.source === source.source && seal.origin === source.origin && new URL(seal.origin).protocol === "https:" &&
          files.length > 0 && files.length <= 24 && digest(JSON.stringify(files)) === source.revision, "Snapshot identity does not match its frozen inputs");
        for (const [name, expected] of files) {
          assert(/^[a-z0-9_-]+\.[a-z0-9]+$/.test(name) && /^[a-f0-9]{64}$/.test(expected), "Invalid frozen input path or hash");
          assert.equal(digest(await readFile(join(root, "..", "raw", name))), expected, "Frozen upstream data changed: " + name);
        }
        snapshots.set(source.revision, seal);
      }
      const seal = snapshots.get(source.revision);
      assert(seal.source === source.source && seal.origin === source.origin, "Snapshot source changed");
    } else {
      assert(source.kind === undefined && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(source.revision) &&
        /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(source.blob), "Invalid Git identity");
    }
    assert(/^artifact-[0-9]{4}$/.test(item.id) && typeof item.request === "string" && item.request.trim() &&
      Buffer.byteLength(item.request) <= 4096 && isWellFormedJsonText(item.request), "Invalid case request");
    assert(item.input && Object.keys(item.input).length === 1 && item.input.path === source.source + "/" + source.path,
      "Input path differs from the pinned Git path");
    const plan = referencePlan(item.family);
    assert(item.expected && typeof item.expected === "object" && !Array.isArray(item.expected) && isWellFormedJsonText(item.expected), "Invalid expected result contract");
    validateResult(resultShape(item.family), item.expected);
    const { buffer } = await readPrefix(workspace, item.input.path, 8192, AbortSignal.timeout(5000));
    assert.equal(digest(buffer), source.sha256, "Pinned artifact SHA-256 changed");
    if (!profile) {
      const gitAlgorithm = source.blob.length === 40 ? "sha1" : "sha256";
      const blob = createHash(gitAlgorithm).update(`blob ${buffer.length}\0`).update(buffer).digest("hex");
      assert.equal(blob, source.blob, "Artifact content does not match Git blob");
    }
    item.referenceSteps = plan.steps.length;
  }
  return { cases, domain, manifestHash: digest(encoded), selectionHash: digest(JSON.stringify(cases.map(item => item.id))) };
}

function bind(template, state) {
  if (Array.isArray(template)) return template.map(item => bind(item, state));
  if (!template || typeof template !== "object") return template;
  if (Object.hasOwn(template, "$ref")) {
    const [first, ...tail] = template.$ref.split(".");
    return tail.reduce((current, key) => {
      assert(current && Object.hasOwn(current, key), "Reference plan output missing");
      return current[key];
    }, state.get(first));
  }
  return Object.fromEntries(Object.entries(template).map(([key, value]) => [key, bind(value, state)]));
}

export async function executeReference(plan, input, call, signal) {
  const state = new Map([["input", input]]);
  for (const item of plan.steps) {
    const response = await call(item.op, bind(item.args, state), signal);
    assert(response?.ok, "Reference primitive did not execute");
    state.set(item.id, response.result);
  }
  return bind(plan.return, state);
}

export function resultDiagnosis(expected, actual) {
  if (isDeepStrictEqual(expected, actual)) return null;
  if (!actual || Array.isArray(actual) || typeof actual !== "object") {
    return { kind: actual === null ? "null" : Array.isArray(actual) ? "array" : typeof actual };
  }
  const expectedKeys = Object.keys(expected), actualKeys = Object.keys(actual);
  const differing = expectedKeys.filter(key => Object.hasOwn(actual, key) && !isDeepStrictEqual(actual[key], expected[key]));
  const typeDiffering = differing.map(field => ({ field, expected: valueType(expected[field]), actual: valueType(actual[field]) }))
    .filter(field => field.expected !== field.actual);
  return {
    kind: "object", missing: expectedKeys.filter(key => !Object.hasOwn(actual, key)),
    unexpectedCount: actualKeys.filter(key => !Object.hasOwn(expected, key)).length,
    differing, ...(typeDiffering.length ? { typeDiffering } : {}),
  };
}

export async function verifyPreflight(path, corpus, fingerprint, toolCount) {
  const receipt = JSON.parse(await readFile(path, "utf8"));
  assert.equal(receipt.domain ?? "coding", corpus.domain, "Preflight qualification is for a different domain");
  assert(receipt.protocol === "artifact-oracle-v1" && receipt.manifestHash === corpus.manifestHash &&
    receipt.selectionHash === corpus.selectionHash && receipt.suiteFingerprint === fingerprint && receipt.cases === corpus.cases.length &&
    receipt.mcpTools === toolCount && ["workflow", "mcp", "sequential"].every(arm => receipt.exact?.[arm] === corpus.cases.length),
  "Missing or stale preflight; do not evaluate a different test suite");
  return receipt;
}
