import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { fullyMetered, pairedTokenBreakdown } from "./token-metrics.mjs";

const domains = ["agent", "research", "analysis", "calculation", "os", "security", "coding"];
const meters = ["input", "output", "total"];
const stable = ["model", "lanes", "maxCompletion", "maxTurns", "caseTimeoutMs", "workflowCache",
  "oracleTools", "sequentialPromptFingerprint", "experimentalDesign"];
const n = (value, digits = 0) => new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(value);
const pct = value => value === null ? "n/a" : n(value, 2) + "%";
const identity = row => [row.domain, row.id, row.family, row.source, row.referenceSteps];
const caseKey = row => row.domain + ":" + row.id;

async function release(directory, version) {
  const stem = "code-workflow-" + version;
  const summary = JSON.parse(await readFile(join(directory, stem + "-summary.json"), "utf8"));
  assert(summary.schema === "stratinfer-" + stem + "-public-v1" &&
    summary.conditions.version === "artifact-paired-" + version && summary.liveOutcomes === 21_000);
  const rows = gunzipSync(await readFile(join(directory, stem + "-cases.jsonl.gz"))).toString("utf8").trimEnd()
    .split(/\r?\n/).map(line => JSON.parse(line));
  assert.equal(rows.length, 21_000);
  return { summary, rows: rows.filter(row => row.arm === "workflow") };
}

export function compareCatalog({ before, after, probe }) {
  const full = before.summary.conditions, compact = after.summary.conditions;
  assert(full.version === "artifact-paired-v12" && compact.version === "artifact-paired-v13");
  assert(stable.every(key => Object.is(full[key], compact[key])), "Model, lane, tool, or control prompt mismatch");
  assert(full.model === probe.model && full.promptFingerprint === probe.styles.full.systemSha256 &&
    compact.promptFingerprint === probe.styles.compact.systemSha256, "The probe and full live releases used different prompts");
  assert(probe.pairs === probe.observations.length && probe.pairs >= 7 && new Set(probe.observations.map(row => row.role)).size === 7 &&
    probe.fullInput > probe.compactInput && probe.savedInput === probe.fullInput - probe.compactInput, "Invalid measured prompt probe");
  assert(full.suiteFingerprint !== compact.suiteFingerprint, "Use independent release fingerprints");
  assert.equal(before.rows.length, 7000);
  assert.equal(after.rows.length, 7000);
  const lookup = new Map(before.rows.map(row => [caseKey(row), row]));
  assert.equal(lookup.size, 7000);
  assert.equal(new Set(after.rows.map(caseKey)).size, 7000);
  const pairs = after.rows.map(current => {
    const previous = lookup.get(caseKey(current));
    assert(previous && isDeepStrictEqual(identity(current), identity(previous)), "Mismatched paired workload");
    return [current, previous];
  });
  const breakdown = group => {
    const metered = group.filter(pair => pair.every(row => row.ok) && fullyMetered(pair));
    return { attempted: group.length, exactFull: group.filter(([, previous]) => previous.ok).length,
      exactCompact: group.filter(([current]) => current.ok).length, metered: metered.length,
      compactOnly: group.filter(([current, previous]) => current.ok && !previous.ok).length,
      fullOnly: group.filter(([current, previous]) => !current.ok && previous.ok).length,
      tokens: pairedTokenBreakdown(metered) };
  };
  const byDomain = {};
  for (const role of domains) {
    assert(before.summary.domains[role].manifestHash === after.summary.domains[role].manifestHash, "Corpus manifest changed: " + role);
    const group = pairs.filter(([row]) => row.domain === role);
    assert.equal(group.length, 1000);
    byDomain[role] = breakdown(group);
  }
  return { aggregate: breakdown(pairs), byDomain };
}

function render({ result, probe, before, after }) {
  const main = result.aggregate, total = after.summary.totals;
  const table = (heads, rows) => ["| " + heads.join(" | ") + " |", "| " + heads.map(() => "---").join(" | ") + " |",
    ...rows.map(row => "| " + row.join(" | ") + " |"), ""];
  return [
    "# Code Workflow v13: compact catalog ablation", "",
    "[Full v13 Workflow / MCP / sequential report](code-workflow-v13.md) · [Frozen full-catalog v12 benchmark](code-workflow-v12.md) · [Prompt probe data](data/code-workflow-v13-prompt-meter.json) · [Targeted pilot](code-workflow-v13-catalog-progress.md)", "",
    "## What changed", "",
    "The compact catalog retains all tool and recipe IDs, bindings, argument types, optional controls and enums. Repeated snapshot policies are stated once; recipe links reuse the named operation's contract. The compile validators, evidence requirements, application tools and control prompts remain unchanged. No task-specific tool filtering was used.", "",
    "The one-token API probe covered " + n(probe.pairs) + " real case pairs. It observed " + n(probe.fullInput) + " → " + n(probe.compactInput) +
      " prompt tokens (" + pct(100 * probe.savedInput / probe.fullInput) + " saved). This is first-request input metering, not exactness or cached compute.", "",
    "## Actual task executions", "",
    "Workflow used the full catalog in v12 and compact in v13. The following comparisons pair the same " + n(main.attempted) +
      " cases and include retries. The input/output table only includes the " + n(main.metered) + " identical exact cases with complete metering.", "",
    ...table(["Token type", "Full Workflow", "Compact Workflow", "Tokens saved", "Savings"], meters.map(type => {
      const metric = main.tokens[type];
      return [type, n(metric.baseline), n(metric.workflow), n(metric.saved), pct(metric.savedPercent)];
    })),
    ...table(["Role", "Full exact", "Compact exact", "Fully metered pairs", "Input saved", "Output saved", "Total saved"],
      domains.map(role => {
        const row = result.byDomain[role];
        return [role, row.exactFull + "/1,000", row.exactCompact + "/1,000", n(row.metered),
          ...meters.map(type => pct(row.tokens[type].savedPercent))];
      })),
    "Full-catalog-only exact outcomes: **" + main.fullOnly + "**; compact-catalog-only exact outcomes: **" + main.compactOnly + "**. Failures are not converted into token savings.", "",
    "Workflow used " + n(before.summary.totals.workflow.modelCalls) + " model calls with the full catalog and " +
      n(total.workflow.modelCalls) + " with the compact catalog. A shorter first prompt is not the whole saving: the number of repair calls also changed. " +
      "See the targeted pilot for cases where the opposite happened.", "",
    "## Operational comparison", "",
    ...table(["Mode", "Exact cases", "P50 (s)", "P95 (s)", "GPU board Wh"],
      [["Workflow v12 full", before.summary.totals.workflow], ["Workflow v13 compact", total.workflow],
        ["MCP STDIO v13", total.mcp], ["Sequential Qwen v13", total.sequential]].map(([label, row]) =>
        [label, n(row.exact), n(row.p50Ms / 1000, 2), n(row.p95Ms / 1000, 2), n(row.joules / 3600, 2)])),
    ...table(["v13 paired baseline", "Exact metered pairs", "Input token savings", "Output token savings", "Total token savings"],
      [["MCP STDIO", after.summary.tokenComparisons.mcp], ["Sequential Qwen", after.summary.tokenComparisons.sequential]].map(([label, row]) =>
        [label, n(row.meteredPairs), ...meters.map(type => pct(row.tokens[type].savedPercent))])),
    "Results are not pooled across versions. Cross-version latency and energy are descriptive: v12 and v13 were different measurement sessions. v13 alone provides the same-campaign control comparison. Board readings omit wall power and no per-token decoding acceleration is established.", "",
    "- Local model: " + after.summary.conditions.model + ".",
    "- Full catalog: " + probe.styles.full.systemSha256 + "; compact catalog: " + probe.styles.compact.systemSha256 + ".",
    "- Qualification status: " + (main.fullOnly === 0 && main.tokens.input.saved > 0
      ? "no loss of exact outcomes and fewer metered input tokens in this suite; available as an opt-in, not selected automatically."
      : "do not switch default: at least one baseline success was lost or measured input tokens did not decrease."), "",
  ].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: {
    before: { type: "string" }, after: { type: "string" }, probe: { type: "string" }, report: { type: "string" },
  } });
  assert(values.before && values.after && values.probe && values.report);
  const [before, after, probe] = await Promise.all([release(values.before, "v12"), release(values.after, "v13"),
    readFile(values.probe, "utf8").then(JSON.parse)]);
  const result = compareCatalog({ before, after, probe });
  await writeFile(values.report, render({ result, probe, before, after }));
  console.log(JSON.stringify(result.aggregate));
}
