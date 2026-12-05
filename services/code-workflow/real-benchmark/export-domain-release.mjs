import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { parseArgs } from "node:util";
import { combineTokenBreakdowns, fullyMetered, pairedTokenBreakdown } from "./token-metrics.mjs";

const domains = {
  agent: "Agent planning", research: "Bibliographic screening", analysis: "Data analysis",
  calculation: "Fixed-point calculation", os: "OS package inspection", security: "Defensive remediation", coding: "Read-only code audit",
};
const modes = { workflow: "Code Workflow", mcp: "MCP STDIO", sequential: "Sequential Qwen" };
const keys = Object.keys(modes), target = 1000;
const releaseVersions = new Map([["artifact-paired-v6", "v6"], ["artifact-paired-v12", "v12"], ["artifact-paired-v13", "v13"]]);
const outcomes = ["exact", "wrong_result", "model_decision", "tool_execution", "budget_exhausted"];
const errorCodes = new Set(["RESULT_MISMATCH", "CASE_TIMEOUT", "MODEL_BUDGET", "UNKNOWN_OPERATION", "INVALID_PLAN", "INVALID_WORKFLOW",
  "INVALID_OUTPUT", "OUTPUT_LIMIT", "INTERMEDIATE_LIMIT", "BAD_REFERENCE", "STEP_FAILED", "UNSUPPORTED", "CANCELLED", "INVALID_UNICODE", "TIMEOUT"]);
const numeric = ["modelCalls", "meteredCalls", "prompt", "completion", "toolCalls", "toolMs", "toolBytes", "ms"];
const sha = data => createHash("sha256").update(data).digest("hex");
const hash = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const slug = value => typeof value === "string" && /^[a-z0-9][a-z0-9-]{0,90}$/.test(value);
const sum = (rows, field) => rows.reduce((total, row) => total + row[field], 0);
const json = async (...path) => JSON.parse(await readFile(join(...path), "utf8"));
const jsonl = text => text.trimEnd().split(/\r?\n/).map(line => JSON.parse(line));
const quantile = (rows, probability) => rows.map(row => row.ms).sort((left, right) => left - right)[Math.ceil(rows.length * probability) - 1];
const percentage = (delta, base) => base ? 100 * delta / base : null;

function safeReceipt(row, arm, manifest) {
  const item = manifest.get(row.id);
  assert(item && row.arm === arm && row.family === item.family && row.source === item.provenance.source &&
    slug(row.family) && slug(row.source) && /^(?:artifact-)\d{4}$/.test(row.id), "Invalid public case identity");
  assert(Number.isSafeInteger(row.referenceSteps) && row.referenceSteps > 0 && row.referenceSteps <= 32 &&
    outcomes.includes(row.outcome) && row.ok === (row.outcome === "exact"), "Invalid live outcome");
  for (const field of numeric) {
    assert(Number.isFinite(row[field]) && row[field] >= 0, "Invalid case metric: " + field);
    if (!["ms", "toolMs"].includes(field)) assert(Number.isSafeInteger(row[field]));
  }
  assert(row.meteredCalls <= row.modelCalls);
  return {
    id: row.id, family: row.family, source: row.source, referenceSteps: row.referenceSteps, arm, outcome: row.outcome, ok: row.ok,
    ...Object.fromEntries(numeric.map(field => [field, row[field]])),
    ...(row.ok ? {} : { error: errorCodes.has(row.error) ? row.error : "OTHER_ERROR" }),
  };
}

function group(rows, field) {
  return Object.fromEntries(Object.entries(Object.groupBy(rows, row => row[field])).sort(([left], [right]) => left.localeCompare(right, "en")));
}

function stats(rows) {
  const exact = rows.filter(row => row.ok).length;
  return {
    attempted: rows.length, exact, modelCalls: sum(rows, "modelCalls"), meteredCalls: sum(rows, "meteredCalls"),
    promptTokens: sum(rows, "prompt"), completionTokens: sum(rows, "completion"), toolCalls: sum(rows, "toolCalls"),
    toolMs: sum(rows, "toolMs"), toolBytes: sum(rows, "toolBytes"), p50Ms: quantile(rows, 0.5), p95Ms: quantile(rows, 0.95),
    failures: Object.fromEntries(Object.entries(group(rows.filter(row => !row.ok), "error")).map(([reason, failed]) => [reason, failed.length])),
  };
}

function paired(workflow, baseline) {
  const lookup = new Map(baseline.map(row => [row.id, row]));
  const pairs = workflow.map(left => {
    const right = lookup.get(left.id);
    assert(right && left.referenceSteps === right.referenceSteps);
    return [left, right];
  });
  const exact = pairs.filter(([left, right]) => left.ok && right.ok);
  const metered = exact.filter(fullyMetered);
  const tokens = pairedTokenBreakdown(metered);
  return {
    bothExact: exact.length, onlyWorkflowExact: pairs.filter(([left, right]) => left.ok && !right.ok).length,
    onlyBaselineExact: pairs.filter(([left, right]) => !left.ok && right.ok).length,
    neitherExact: pairs.filter(([left, right]) => !left.ok && !right.ok).length,
    meteredPairs: metered.length, tokens, workflowTokens: tokens.total.workflow, baselineTokens: tokens.total.baseline,
    savingPercent: tokens.total.savedPercent,
    pairedMedianDeltaMs: exact.length ? quantile(exact.map(([left, right]) => ({ ms: left.ms - right.ms })), 0.5) : null,
  };
}

const number = (value, digits = 0) => value === null ? "n/a" : new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(value);
const seconds = value => value === null ? "n/a" : number(value / 1000, 2);
const percent = value => value === null ? "n/a" : number(value, 2) + "%";
const code = value => String.fromCharCode(96) + value + String.fromCharCode(96);
const table = (columns, rows) => ["| " + columns.join(" | ") + " |", "| " + columns.map(() => "---").join(" | ") + " |",
  ...rows.map(row => "| " + row.join(" | ") + " |"), ""];
const tokenTable = comparisons => table(["Baseline", "Paired cases", "Token type", "Workflow", "Baseline tokens", "Tokens saved", "Savings"],
  Object.entries(comparisons).flatMap(([arm, comparison]) => Object.entries(comparison.tokens).map(([type, item]) => [
    modes[arm], number(comparison.meteredPairs), type, number(item.workflow), number(item.baseline), number(item.saved), percent(item.savedPercent),
  ])));
const savings = (workflow, baseline) => percent(percentage(baseline - workflow, baseline));

function v13Tradeoffs(results, totals, tokenComparisons) {
  const workflow = totals.workflow;
  const acrossControls = predicate => Object.entries(results)
    .filter(([, item]) => keys.slice(1).every(arm => predicate(item, arm)))
    .map(([domain]) => domains[domain]).join(", ") || "none";
  const strongest = acrossControls((item, arm) => item.arms.workflow.exact >= item.arms[arm].exact &&
    item.arms.workflow.p95Ms < item.arms[arm].p95Ms && item.energy.workflow.joules < item.energy[arm].joules &&
    item.comparisons[arm].tokens.total.saved > 0);
  const higherTokens = acrossControls((item, arm) => item.comparisons[arm].tokens.total.saved < 0);
  const worseTail = acrossControls((item, arm) => item.arms.workflow.p95Ms > item.arms[arm].p95Ms);
  const higherEnergy = acrossControls((item, arm) => item.energy.workflow.joules > item.energy[arm].joules);
  return [
    "## Gains and losses against the live v13 controls", "",
    "Positive values mean Workflow uses less time, fewer tokens or less board energy. Negative values are regressions. Time and energy include all attempts; token comparisons use only exact, fully metered pairs.", "",
    ...table(["Baseline", "Additional exact cases", "Batch time saved", "P95 saved", "GPU board energy saved", "Input tokens saved", "Output tokens saved", "Total tokens saved"],
      keys.slice(1).map(arm => {
        const other = totals[arm], tokens = tokenComparisons[arm].tokens;
        return [modes[arm], number(workflow.exact - other.exact), savings(workflow.seconds, other.seconds),
          savings(workflow.p95Ms, other.p95Ms), savings(workflow.joules, other.joules),
          ...["input", "output", "total"].map(type => percent(tokens[type].savedPercent))];
      })),
    ...table(["Role", "Token saving vs MCP", "Token saving vs direct", "GPU saving vs MCP", "GPU saving vs direct", "P95 saving vs MCP", "P95 saving vs direct"],
      Object.entries(results).map(([domain, item]) => [
        domains[domain], ...keys.slice(1).map(arm => percent(item.comparisons[arm].tokens.total.savedPercent)),
        ...keys.slice(1).map(arm => savings(item.energy.workflow.joules, item.energy[arm].joules)),
        ...keys.slice(1).map(arm => savings(item.arms.workflow.p95Ms, item.arms[arm].p95Ms)),
      ])),
    "**Measured trade-offs against both controls.** At least the same exactness with lower total tokens, P95 and GPU energy: " + strongest +
      ". Higher paired token cost: " + higherTokens + ". Slower P95: " + worseTail + ". Higher GPU energy: " + higherEnergy + ".", "",
    "These gains describe end-to-end execution on the benchmark, not acceleration of neural decoding or a universal API cost reduction. For the catalog-only token comparison and the targeted unseen-OS exception, see the [ablation](code-workflow-v13-catalog-ablation.md) and [pilot](code-workflow-v13-catalog-progress.md).", "",
  ];
}

export function renderReport(data) {
  const { conditions, domains: results, liveOutcomes, totals, tokenComparisons } = data;
  const release = releaseVersions.get(conditions.version);
  assert(release, "Unknown public benchmark protocol");
  const stem = "code-workflow-" + release;
  const lines = ["# Code Workflow " + release + ": seven-domain benchmark", "",
    number(liveOutcomes) + " measured executions across 7,000 frozen cases. Each case ran through the same three modes.", "",
    (release === "v13" ? "[v13 test protocol](../docs/code-workflow-v13-test-protocol.md) · [Full vs. compact catalog](code-workflow-v13-catalog-ablation.md)"
      : "[Test protocol](../docs/code-workflow-test-protocol.md)") + " · [Datasets and scope](../docs/code-workflow-domains.md) · [Summary data](data/" + stem + "-summary.json) · [Case metrics (gzip)](data/" + stem + "-cases.jsonl.gz)", "",
    "## Overall results", "",
    ...table(["Mode", "Exact / attempted", "Accuracy", "P50 (s)", "P95 (s)", "Batch time (h)", "GPU energy (Wh)", "J / exact"],
      keys.map(arm => {
        const item = totals[arm];
        return [modes[arm], number(item.exact) + " / " + number(item.attempted), percent(percentage(item.exact, item.attempted)),
          seconds(item.p50Ms), seconds(item.p95Ms), number(item.seconds / 3600, 2), number(item.joules / 3600, 2), number(item.joulesPerExact, 2)];
      })),
    "Overall figures weight the seven equal-size cohorts equally. Overall latency percentiles are calculated from individual cases, not averages of per-domain percentiles.", "",
    "## Token usage across all domains", "",
    ...table(["Mode", "Metered / total Qwen calls", "Reported input tokens", "Reported output tokens"], keys.map(arm => {
      const item = totals[arm];
      return [modes[arm], number(item.meteredCalls) + " / " + number(item.modelCalls), number(item.promptTokens), number(item.completionTokens)];
    })),
    "The totals above include available usage from both successful and failed attempts. The paired comparison below uses only identical case IDs answered exactly with all calls metered in both modes. Cohorts can differ by baseline; global savings divide summed token deltas by summed baseline tokens, not by an average of domain percentages.", "",
    ...tokenTable(tokenComparisons),
    ...(release === "v13" ? v13Tradeoffs(results, totals, tokenComparisons) : []),
    "## Measurement conditions", "",
    "- Model: " + code(conditions.model) + "; execution protocol: " + code(conditions.version) + ".",
    "- " + conditions.lanes + " clients per mode; modes ran in separate GPU measurement blocks. Workflow plan cache disabled." +
      (release === "v13" ? " Workflow used the compact catalog; the MCP and sequential prompts were unchanged." : ""),
    "- Engine requests use temperature zero. Sequential modes have at most " + conditions.maxTurns + " turns, " + number(conditions.maxCompletion) + " completion tokens and " + conditions.caseTimeoutMs / 1000 + " seconds per case. Workflow allows one repair of an invalid plan; this compares execution designs, not equal model-call counts.",
    "- Source, prompt and suite fingerprints are listed in the summary JSON. Every cohort passed exact three-path preflight qualification before inference.",
    "- GPU energy is the sum of board counters, including failed cases; CPU, RAM, storage and wall power are unmeasured. The idle estimate is reported separately in the JSON.",
    "- Input and output tokens are the API prompt and completion counters. Missing usage is never imputed. These are not measurements of uncached GPU prefill work or pricing. Latency includes local queueing.", "",
    "## Per-domain results", "",
    ...table(["Domain", "Mode", "Exact", "P50 (s)", "P95 (s)", "Cases / hour", "GPU energy (Wh)", "J / exact"],
      Object.entries(results).flatMap(([domain, result]) => keys.map(arm => {
        const item = result.arms[arm], energy = result.energy[arm];
        return [domains[domain], modes[arm], item.exact + " / " + item.attempted, seconds(item.p50Ms), seconds(item.p95Ms),
          number(item.attempted * 3600 / energy.seconds, 1), number(energy.joules / 3600, 2), number(energy.joulesPerExact, 2)];
      }))),
  ];
  for (const [domain, result] of Object.entries(results)) {
    lines.push("### " + domains[domain], "", "Manifest SHA-256: " + code(result.manifestHash) + ".", "",
      ...table(["Mode", "Qwen calls", "Metered calls", "Input tokens", "Output tokens", "Tool calls", "Tool payload (KiB)", "Errors"],
        keys.map(arm => {
          const item = result.arms[arm];
          const failure = Object.entries(item.failures).map(([reason, count]) => code(reason) + ": " + count).join(", ");
          return [modes[arm], number(item.modelCalls), number(item.meteredCalls), number(item.promptTokens), number(item.completionTokens),
            number(item.toolCalls), number(item.toolBytes / 1024, 2), failure || "None"];
        })),
      ...table(["Workflow vs.", "Both exact", "Workflow only", "Baseline only", "Neither", "Fully metered pairs", "Median paired latency delta (s)"],
        Object.entries(result.comparisons).map(([arm, item]) => [modes[arm], item.bothExact, item.onlyWorkflowExact, item.onlyBaselineExact,
          item.neitherExact, item.meteredPairs, seconds(item.pairedMedianDeltaMs)])),
      ...tokenTable(result.comparisons),
      ...table(["Case family", ...keys.map(arm => modes[arm])],
        Object.entries(result.families).map(([family, grouped]) => [code(family), ...keys.map(arm => grouped[arm].exact + " / " + grouped[arm].attempted)])));
  }
  lines.push("## Interpretation and limits", "",
    "- Treat quality, latency, tokens and GPU energy together. A fast failed case is not a successful optimization, and an exact-only token comparison does not replace the all-case accuracy table.",
    "- The cohorts measure constrained tasks over public records. They do not establish live web research, patch-writing success, long-horizon autonomous collaboration, arbitrary OS administration, or general cybersecurity performance.",
    "- Secondary records may recur in agent and security cases. Results are descriptive for these cohorts; no independence across all cases or statistical significance is claimed.",
    "- The coding cohort is reused from v5 and is not independent out-of-distribution evidence. GPU block attribution is valid only if competing workloads were absent.",
    "- The public case ledger excludes raw source records, prompts, completions, free-form errors, local filesystem paths and GPU identifiers.", "");
  return lines.join("\n");
}

export async function exportRelease({ corpus, results, output }) {
  const completion = await json(results, "domain-comparison.json");
  assert(completion.complete && completion.liveOutcomes === Object.keys(domains).length * keys.length * target &&
    Object.keys(completion.domains).length === Object.keys(domains).length, "The complete seven-domain suite is required");
  const conditions = Object.fromEntries(["version", "model", "lanes", "maxCompletion", "maxTurns", "caseTimeoutMs", "workflowCache", "suiteFingerprint",
    "oracleTools", "promptFingerprint", "sequentialPromptFingerprint", "experimentalDesign"].map(key => [key, completion.conditions[key]]));
  const release = releaseVersions.get(conditions.version);
  assert(release && conditions.experimentalDesign === "one arm at a time" && conditions.workflowCache === false &&
    /^[\w.-]{1,96}$/.test(conditions.model) && [conditions.suiteFingerprint, conditions.promptFingerprint, conditions.sequentialPromptFingerprint].every(hash));
  const rows = [], result = {};
  for (const domain of Object.keys(domains)) {
    const saved = completion.domains[domain], gate = await json(results, domain, "preflight.json");
    const manifest = await readFile(join(corpus, domain, "manifest.jsonl"), "utf8");
    const manifestHash = sha(manifest);
    assert(saved?.header?.domain === domain && saved.header.manifestHash === manifestHash && saved.header.cases === target &&
      saved.footer.outcomes === keys.length * target && gate.domain === domain && gate.cases === target && gate.manifestHash === manifestHash &&
      gate.suiteFingerprint === conditions.suiteFingerprint && gate.mcpTools === conditions.oracleTools && hash(gate.selectionHash) && !gate.faults.length);
    const items = new Map(jsonl(manifest).map(row => [row.id, row]));
    assert.equal(items.size, target);
    const sources = {};
    for (const item of items.values()) {
      const source = item.provenance;
      assert(slug(source.source) && /^[a-f0-9]{40,64}$/.test(source.revision));
      const url = new URL(source.origin);
      assert(url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash);
      const identity = sources[source.source] ??= { origin: url.href, revision: source.revision, cases: 0 };
      assert(identity.origin === url.href && identity.revision === source.revision);
      identity.cases++;
    }
    const perArm = {}, energy = {}, arms = {};
    for (const arm of keys) {
      const records = jsonl(await readFile(join(results, domain, arm + ".jsonl"), "utf8"));
      const header = records.shift(), footer = records.pop();
      assert(gate.exact[arm] === target && header.type === "start" && header.domain === domain && header.manifestHash === manifestHash &&
        header.selectionHash === gate.selectionHash && header.arms.length === 1 && header.arms[0] === arm && header.cases === target &&
        Object.entries(conditions).every(([key, value]) => key === "experimentalDesign" || Object.is(header[key], value)) &&
        footer.type === "finish" && footer.outcomes === target && records.length === target);
      const evidence = records.map(row => safeReceipt(row, arm, items)).sort((left, right) => left.id.localeCompare(right.id, "en"));
      assert.equal(new Set(evidence.map(row => row.id)).size, target);
      perArm[arm] = evidence;
      arms[arm] = stats(evidence);
      const meter = saved.energy.paired[arm];
      assert(meter.attempted === target && meter.exact === arms[arm].exact && Number.isFinite(meter.joules) && meter.joules >= 0 &&
        Number.isFinite(meter.seconds) && meter.seconds > 0 && Number.isFinite(meter.idleEstimateJoules) && meter.idleEstimateJoules >= 0);
      assert(meter.devices.every(device => /^[a-zA-Z0-9 -]{3,72}$/.test(device.name)
        && Number.isFinite(device.joules) && device.joules >= 0 && Number.isFinite(device.idleEstimateJoules) && device.idleEstimateJoules >= 0));
      energy[arm] = { joules: meter.joules, seconds: meter.seconds, idleEstimateJoules: meter.idleEstimateJoules,
        joulesPerExact: meter.exact ? meter.joules / meter.exact : null,
        devices: meter.devices.map(({ name, joules, idleEstimateJoules }) => ({ name, joules, idleEstimateJoules })) };
      rows.push(...evidence.map(row => ({ domain, ...row })));
    }
    const stratify = field => Object.fromEntries(Object.entries(group(Object.values(perArm).flat(), field)).map(([name, evidence]) => [
      name, Object.fromEntries(keys.map(arm => [arm, stats(evidence.filter(row => row.arm === arm))])),
    ]));
    const comparisons = Object.fromEntries(keys.slice(1).map(arm => [arm, paired(perArm.workflow, perArm[arm])]));
    result[domain] = { manifestHash, sources, arms, energy, comparisons, families: stratify("family"), referenceSteps: stratify("referenceSteps") };
  }
  assert.equal(rows.length, completion.liveOutcomes);
  const totals = Object.fromEntries(keys.map(arm => {
    const measures = Object.values(result).map(domain => domain.energy[arm]);
    const totals = stats(rows.filter(row => row.arm === arm)), joules = sum(measures, "joules");
    return [arm, { ...totals, joules, seconds: sum(measures, "seconds"), joulesPerExact: totals.exact ? joules / totals.exact : null }];
  }));
  const tokenComparisons = Object.fromEntries(keys.slice(1).map(arm => {
    const comparisons = Object.values(result).map(domain => domain.comparisons[arm]);
    return [arm, { meteredPairs: sum(comparisons, "meteredPairs"), tokens: combineTokenBreakdowns(comparisons.map(item => item.tokens)) }];
  }));
  const stem = "code-workflow-" + release;
  const payload = { schema: "stratinfer-" + stem + "-public-v1", liveOutcomes: rows.length, conditions, totals, tokenComparisons, domains: result };
  await mkdir(join(output, "data"), { recursive: true });
  await writeFile(join(output, stem + ".md"), renderReport(payload), "utf8");
  await writeFile(join(output, "data", stem + "-summary.json"), JSON.stringify(payload, null, 2) + "\n", "utf8");
  await writeFile(join(output, "data", stem + "-cases.jsonl.gz"), gzipSync(rows.map(row => JSON.stringify(row)).join("\n") + "\n", { level: 9 }));
  console.log(JSON.stringify({ complete: true, liveOutcomes: rows.length, domains: Object.keys(result) }));
}

if (process.argv[1] && import.meta.url === (await import("node:url")).pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { corpus: { type: "string" }, results: { type: "string" }, output: { type: "string" } } });
  assert(values.corpus && values.results && values.output, "Provide --corpus, --results and --output");
  await exportRelease(values);
}
