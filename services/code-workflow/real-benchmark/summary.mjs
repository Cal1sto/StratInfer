import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { fullyMetered, pairedTokenBreakdown } from "./token-metrics.mjs";

const { values } = parseArgs({ options: { receipts: { type: "string" }, energy: { type: "string" }, status: { type: "boolean" }, markdown: { type: "boolean" } } });
assert(values.receipts, "Set --receipts FILE [--status | --markdown]");
const text = await readFile(values.receipts, "utf8");
const rows = text.trimEnd().split(/\r?\n/).map(line => JSON.parse(line));
const header = rows.shift(), footer = rows.at(-1)?.type === "finish" ? rows.pop() : null;
assert.equal(header.type, "start");
const groups = Object.groupBy(rows, row => row.arm);
const results = Object.fromEntries(header.arms.map(arm => [arm, {
  evaluated: (groups[arm] ?? []).length, exact: (groups[arm] ?? []).filter(row => row.ok).length,
}]));
if (values.status) {
  console.log(JSON.stringify({ complete: !!footer, cases: header.cases, outcomes: rows.length, expected: header.cases * header.arms.length, results }));
  process.exit(0);
}

assert(header.cases === 1000 && footer?.outcomes === 3000 && rows.length === 3000, "A full report requires all 3,000 live outcomes");
assert(["artifact-paired-v5", "artifact-paired-v6", "artifact-paired-v7", "artifact-paired-v8", "artifact-paired-v9", "artifact-paired-v10", "artifact-paired-v11", "artifact-paired-v12", "artifact-paired-v13"].includes(header.version) && header.oracleCases === 1000 && header.oracleTools === header.mcpTools &&
  /^[a-f0-9]{64}$/.test(header.suiteFingerprint) && /^[a-f0-9]{64}$/.test(header.selectionHash),
"A complete oracle qualification must match the measured cohort");
const pairing = new Map();
for (const row of rows) {
  assert(header.arms.includes(row.arm));
  assert(["exact", "wrong_result", "tool_execution", "model_decision", "budget_exhausted"].includes(row.outcome) &&
    row.ok === (row.outcome === "exact"), "Invalid or unqualified outcome");
  if (!pairing.has(row.id)) pairing.set(row.id, new Map());
  const slots = pairing.get(row.id);
  if (header.version !== "artifact-paired-v5") {
    const first = slots.values().next().value;
    assert(Number.isSafeInteger(row.referenceSteps) && row.referenceSteps > 0 &&
      (!first || ["family", "source", "referenceSteps"].every(field => first[field] === row[field])), "Inconsistent paired case metadata");
  }
  assert(!slots.has(row.arm), "Duplicate arm result");
  slots.set(row.arm, row);
}
assert(pairing.size === 1000 && [...pairing.values()].every(slots => slots.size === header.arms.length));
const sum = (rows, pick) => rows.reduce((total, row) => total + pick(row), 0);
const tokens = row => row.prompt + row.completion;
const rounded = value => Number(value.toFixed(3));
const timing = (values, probability) => {
  const sorted = values.toSorted((left, right) => left - right);
  return sorted.length ? rounded(sorted[Math.max(0, Math.ceil(sorted.length * probability) - 1)]) : null;
};
const metrics = group => ({
  evaluated: group.length, exact: group.filter(row => row.ok).length, modelCalls: sum(group, row => row.modelCalls),
  toolCalls: sum(group, row => row.toolCalls), meteredCalls: sum(group, row => row.meteredCalls),
  promptTokensReported: sum(group, row => row.prompt), completionTokensReported: sum(group, row => row.completion),
  p50Ms: timing(group.map(row => row.ms), 0.5), p95Ms: timing(group.map(row => row.ms), 0.95),
  toolPayloadBytes: sum(group, row => row.toolBytes), toolWallMs: rounded(sum(group, row => row.toolMs)),
  failures: Object.fromEntries(Object.entries(Object.groupBy(group.filter(row => !row.ok), row => row.error)).map(([reason, failures]) => [reason, failures.length])),
  outcomes: Object.fromEntries(Object.entries(Object.groupBy(group, row => row.outcome)).map(([kind, entries]) => [kind, entries.length])),
});

const armMetrics = Object.fromEntries(header.arms.map(arm => [arm, metrics(groups[arm])]));
const comparisons = Object.fromEntries(["mcp", "sequential"].map(arm => {
  const pairs = [...pairing.values()].map(slots => [slots.get("workflow"), slots.get(arm)]);
  const correctBoth = pairs.filter(([left, right]) => left.ok && right.ok);
  const metered = correctBoth.filter(fullyMetered);
  const breakdown = pairedTokenBreakdown(metered);
  return [arm, {
    bothExact: correctBoth.length, bothExactAndFullyMetered: metered.length,
    onlyWorkflowExact: pairs.filter(([left, right]) => left.ok && !right.ok).length,
    onlyBaselineExact: pairs.filter(([left, right]) => !left.ok && right.ok).length,
    neitherExact: pairs.filter(([left, right]) => !left.ok && !right.ok).length,
    workflowTokens: breakdown.total.workflow, baselineTokens: breakdown.total.baseline, tokens: breakdown,
    savingPct: breakdown.total.savedPercent === null ? null : rounded(breakdown.total.savedPercent),
    medianPairedLatencyDeltaMs: timing(correctBoth.map(([left, right]) => left.ms - right.ms), 0.5),
    tokenWins: metered.filter(([left, right]) => tokens(left) < tokens(right)).length,
  }];
}));
const stratify = key => Object.fromEntries(Object.entries(Object.groupBy(rows, row => row[key])).map(([value, subset]) => [
  value, Object.fromEntries(header.arms.map(arm => [arm, metrics(subset.filter(row => row.arm === arm))])),
]));
const energy = values.energy ? JSON.parse(await readFile(values.energy, "utf8")) : null;
if (energy) {
  assert.equal(header.experimentalDesign, "one arm at a time", "Do not attribute interleaved GPU consumption to each arm");
  for (const arm of header.arms) {
    const measured = energy.paired?.[arm];
    assert(measured && measured.attempted === armMetrics[arm].evaluated && measured.exact === armMetrics[arm].exact &&
      Number.isFinite(measured.joules) && measured.joules >= 0 && measured.seconds > 0, "Energy coverage differs from the paired cohort");
  }
}
const report = { header, footer, arms: armMetrics, comparisons, bySource: stratify("source"), byFamily: stratify("family"),
  ...(header.version !== "artifact-paired-v5" ? { byReferenceSteps: stratify("referenceSteps") } : {}), ...(energy ? { energy } : {}) };
if (!values.markdown) console.log(JSON.stringify(report, null, 2));
else {
  console.log(`# Paired comparison: Code Workflow, MCP and sequential Qwen

- **Model:** \`${header.model}\` on the same local server for all three modes.
- **Cohort:** ${header.domain && header.domain !== "coding" ? "domain " + header.domain + ", 1,000 cases from frozen public data" : "1,000 distinct Git artifacts"}, 3,000 executions. Workflow cache disabled.
- **Independent qualification:** all 1,000 reference outputs must match in each path before inference. Model errors count as failures; infrastructure faults stop measurement.
- **Load:** ${header.lanes} clients per mode, ${header.experimentalDesign === "one arm at a time" ? "modes run separately" : "interleaved modes"}. Case durations include engine queueing.
- **Corpus identity:** \`${header.manifestHash}\`.

| Mode | Exact results | Metered / total Qwen calls | Tool calls | Reported input tokens | Reported output tokens | P50 (ms) | P95 (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|`);
  for (const [name, arm] of Object.entries(armMetrics)) {
    console.log(`| ${name} | ${arm.exact}/${arm.evaluated} | ${arm.meteredCalls}/${arm.modelCalls} | ${arm.toolCalls} | ${arm.promptTokensReported} | ${arm.completionTokensReported} | ${arm.p50Ms} | ${arm.p95Ms} |`);
  }
  console.log(`
| Baseline | Both exact | Workflow only | Baseline only | Neither | Metered pairs | Workflow tokens | Baseline tokens | Savings | Median paired latency delta (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|`);
  for (const [name, pair] of Object.entries(comparisons)) {
    console.log(`| ${name} | ${pair.bothExact} | ${pair.onlyWorkflowExact} | ${pair.onlyBaselineExact} | ${pair.neitherExact} | ${pair.bothExactAndFullyMetered} | ${pair.workflowTokens} | ${pair.baselineTokens} | ${pair.savingPct ?? "n/a"} % | ${pair.medianPairedLatencyDeltaMs ?? "n/a"} |`);
  }
  console.log(`
### Measured tokens on exact, fully metered pairs

| Baseline | Paired cases | Token type | Workflow | Baseline tokens | Tokens saved | Savings |
|---|---:|---|---:|---:|---:|---:|`);
  for (const [name, pair] of Object.entries(comparisons)) {
    for (const [type, item] of Object.entries(pair.tokens)) {
      const saving = item.savedPercent === null ? "n/a" : `${rounded(item.savedPercent)}%`;
      console.log(`| ${name} | ${pair.bothExactAndFullyMetered} | ${type} | ${item.workflow} | ${item.baseline} | ${item.saved} | ${saving} |`);
    }
  }
  if (energy) {
    console.log(`
### NVIDIA board energy (NVML)

| Mode | Batch duration (s) | Raw GPU energy (Wh) | J per exact result | Estimated idle equivalent (Wh) |
|---|---:|---:|---:|---:|`);
    for (const [name, arm] of Object.entries(energy.paired)) {
      console.log(`| ${name} | ${rounded(arm.seconds)} | ${rounded(arm.wh)} | ${arm.joulesPerExact === null ? "n/a" : rounded(arm.joulesPerExact)} | ${rounded(arm.idleEstimateJoules / 3600)} |`);
    }
    for (const arm of ["mcp", "sequential"]) {
      const reference = energy.paired[arm].wh, tested = energy.paired.workflow.wh;
      if (reference > 0) console.log(`- Workflow vs. ${arm}, raw batch GPU energy difference: ${rounded(100 * (tested / reference - 1))} %.`);
    }
    console.log("\nBoard energy only: CPU, RAM, power supply and wall power are unmeasured. The cost of failures is included. Other GPU loads can contaminate a measurement block.");
  }
  console.log(`
### Interpretation

Reported input and output totals include available API usage from successful and failed attempts; missing usage is not estimated. Input and output savings are calculated separately on the same exact, fully metered pairs. Negative savings mean Workflow used more tokens. These counters do not measure uncached prefill or billing. The two baseline modes use the same model-visible protocol; one uses MCP STDIO and the other calls local primitives directly.

${header.domain && header.domain !== "coding" ? "Tasks use identifiable public data and are not sampled production requests. The results cover the declared capabilities, not every activity in this role." : "Tasks use Git-tracked files, not replicated fixtures. The results cover read-only documentation, navigation, fingerprints and maintenance checks; they do not measure production requests or issue resolution."}

See the companion JSON for results by source and family, failures and metering coverage.
`);
}
