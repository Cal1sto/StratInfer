import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const [runsPath, tokensPath] = process.argv.slice(2);
assert(runsPath && tokensPath, "Usage: summarize-qualification.mjs case-receipts.jsonl token-receipts.jsonl");
const jsonl = async path => (await readFile(path, "utf8")).trimEnd().split(/\r?\n/).map(line => JSON.parse(line));
const rows = await jsonl(runsPath), tokens = await jsonl(tokensPath);
const header = rows.shift(), footer = rows.pop();
assert.equal(header.type, "start");
assert.equal(footer.type, "finish");
assert.equal(header.requested, 1000, "Publishing requires the complete 1000-case run");
assert.equal(footer.seen, 1000);
assert.equal(rows.length, 1000);
assert.equal(new Set(rows.map(row => row.id)).size, 1000);
assert.equal(footer.passed, rows.filter(row => row.ok).length);
const measured = new Map(tokens.map(row => [row.id, row]));
assert.equal(tokens.length, measured.size);
assert.equal(measured.size, footer.passed, "Exact token counts required for all matched pairs");
for (const row of rows.filter(row => row.ok)) assert(measured.has(row.id));
assert(rows.every(row => row.cached || (row.usage?.observed && Number.isSafeInteger(row.usage.prompt) && Number.isSafeInteger(row.usage.completion))),
  "Missing actual model usage; do not infer it from bytes");
const rounded = value => Number(value.toFixed(3));
const sum = (values, select) => values.reduce((total, value) => total + select(value), 0);
function timing(values) {
  const sorted = values.filter(Number.isFinite).sort((left, right) => left - right);
  const at = probability => sorted.length ? rounded(sorted[Math.max(0, Math.ceil(probability * sorted.length) - 1)]) : null;
  return { count: sorted.length, p50: at(0.5), p95: at(0.95), max: at(1) };
}
function metrics(group) {
  const good = group.filter(row => row.ok), fresh = group.filter(row => !row.cached), cached = group.filter(row => row.cached);
  const legacy = sum(good, row => measured.get(row.id).legacy);
  const workflow = sum(good, row => measured.get(row.id).workflow);
  const matchedPlanning = sum(good, row => row.usage.prompt + row.usage.completion);
  return {
    cases: group.length, exact: good.length, freshPlans: fresh.length, cachedPlans: cached.length,
    modelCalls: sum(group, row => row.attempts), repairs: sum(group, row => Math.max(0, row.attempts - 1)),
    actualPlannerPromptTokens: sum(group, row => row.usage.prompt), actualPlannerCompletionTokens: sum(group, row => row.usage.completion),
    matched: {
      separateToolCalls: sum(good, row => row.legacyCalls), workflowDispatches: good.length,
      legacyBytes: sum(good, row => row.legacyBytes), workflowBytes: sum(good, row => row.workflowBytes),
      legacyToolTokens: legacy, workflowResultTokens: workflow, actualPlannerTokens: matchedPlanning,
      toolTokensReductionPct: legacy ? rounded(100 * (1 - workflow / legacy)) : null,
      versusLegacyToolTrafficIncludingPlannerPct: legacy ? rounded(100 * (1 - (workflow + matchedPlanning) / legacy)) : null,
    },
    freshCompileMs: timing(fresh.map(row => row.planMs)), cachedCompileMs: timing(cached.map(row => row.planMs)),
    executionMs: timing(good.map(row => row.executionMs)), separateExecutionMs: timing(good.map(row => row.legacyMs)),
  };
}
const by = key => Object.fromEntries([...new Set(rows.map(row => row[key]))].sort().map(value => [value, metrics(rows.filter(row => row[key] === value))]));
console.log(JSON.stringify({
  model: header.model, corpus: header.corpus, promptFingerprint: header.promptFingerprint, elapsedSeconds: rounded(footer.seconds),
  lanes: header.lanes, cacheEntries: header.cache, total: metrics(rows), languages: by("language"), families: by("family"),
  errors: rows.filter(row => !row.ok).map(({ id, stage, error, detail }) => ({ id, stage, error, detail })),
  limits: "Synthetic workload; separate executor is a correct tool replay, not live baseline model calls. Exact matched pairs only for transport. No energy or GPU inference speed comparison.",
}, null, 2));
