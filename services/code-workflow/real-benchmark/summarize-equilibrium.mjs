import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { comparisonTransitions, rankSettings } from "./equilibrium.mjs";

const { values } = parseArgs({ options: {
  directory: { type: "string" }, full: { type: "string" }, selection: { type: "string" },
  historical: { type: "string" }, "coding-baseline": { type: "string" },
} });
assert(values.directory && values.full && values.selection, "Provide --directory, --full and --selection");
const domains = ["agent", "research", "analysis", "calculation", "os", "security", "coding"];
const arms = ["workflow", "mcp", "sequential"];
const laneLevels = [2, 4, 8];
const json = async path => JSON.parse(await readFile(path, "utf8"));
const readRows = async path => (await readFile(path, "utf8")).trimEnd().split(/\r?\n/).map(line => JSON.parse(line));
const full = await json(join(values.full, "domain-comparison.json"));
const selection = await json(join(values.selection, "selection.json"));
assert(full.complete && full.liveOutcomes === 21_000 && full.conditions.version === "artifact-paired-v10");
const identities = item => item.devices.map(({ name, uuid }) => [name, uuid]).sort();
const hardware = identities(full.domains.agent.energy.paired.workflow);

const quantile = (rows, probability) => {
  const values = rows.map(row => row.ms).sort((left, right) => left - right);
  return values[Math.ceil(values.length * probability) - 1];
};
const sum = (rows, field) => rows.reduce((total, row) => total + row[field], 0);
function basic(rows) {
  assert(rows.length && rows.every(row => ["ms", "prompt", "completion", "modelCalls", "meteredCalls"].every(field =>
    Number.isFinite(row[field]) && row[field] >= 0) && row.meteredCalls <= row.modelCalls));
  const failures = Object.groupBy(rows.filter(row => !row.ok), row => /^[A-Z][A-Z_]{1,39}$/.test(row.error ?? "") ? row.error : "OTHER_ERROR");
  return { attempted: rows.length, exact: rows.filter(row => row.ok).length, p50Ms: quantile(rows, 0.5), p95Ms: quantile(rows, 0.95),
    modelCalls: sum(rows, "modelCalls"), meteredCalls: sum(rows, "meteredCalls"), promptPerCase: sum(rows, "prompt") / rows.length,
    completionPerCase: sum(rows, "completion") / rows.length,
    errors: Object.fromEntries(Object.entries(failures).map(([reason, group]) => [reason, group.length])) };
}
const results = {};
for (const domain of domains) {
  const current = full.domains[domain], chosen = selection.domains[domain], candidates = [];
  assert(current.header.manifestHash === chosen.originalManifestHash && current.header.domain === domain);
  let fixedSelection, fixedCaseMap;
  const transitions = {};
  const history = domain === "coding" ? values["coding-baseline"] : values.historical ? join(values.historical, domain) : null;
  if (history) for (const arm of arms) {
    const historical = await readRows(join(history, arm + ".jsonl")).catch(error => {
      if (error.code !== "ENOENT") throw error;
      return null;
    });
    if (!historical) continue;
    const updated = await readRows(join(values.full, domain, arm + ".jsonl"));
    assert(historical[0].manifestHash === current.header.manifestHash && historical[0].model === current.header.model &&
      historical[0].arms.length === 1 && historical[0].arms[0] === arm, "Historical receipts do not describe the same original cases");
    const previousRows = historical.filter(row => row.id);
    transitions[arm] = { previousVersion: historical[0].version, previousFinished: historical.at(-1)?.type === "finish",
      outcomes: comparisonTransitions(previousRows, updated.filter(row => row.id)) };
    assert((transitions[arm].outcomes.all?.compared ?? 0) === previousRows.length, "Unmatched historical cases");
  }
  for (const lanes of laneLevels) {
    const folder = join(values.directory, "lanes-" + lanes, domain);
    const oracle = await json(join(folder, "preflight.json"));
    const receipts = await readRows(join(folder, "paired.jsonl"));
    const header = receipts.shift(), footer = receipts.pop();
    const energy = await json(join(folder, "energy.json"));
    assert(header.domain === domain && header.lanes === lanes && header.cases === chosen.cases && oracle.domain === domain &&
      oracle.cases === chosen.cases && header.oracleCases === chosen.cases && header.manifestHash === chosen.calibrationManifestHash &&
      oracle.manifestHash === header.manifestHash && oracle.selectionHash === header.selectionHash &&
      oracle.suiteFingerprint === header.suiteFingerprint && oracle.mcpTools === header.oracleTools &&
      header.mcpTools === header.oracleTools && !oracle.faults.length &&
      header.experimentalDesign === "one arm at a time" && footer.type === "finish" && footer.outcomes === chosen.cases * arms.length &&
      receipts.length === footer.outcomes && arms.every(arm => oracle.exact[arm] === chosen.cases) &&
      Object.entries(full.conditions).every(([field, value]) => field === "lanes" || Object.is(header[field], value)), "Incompatible calibration cohort");
    const lanesSelection = header.selectionHash;
    if (fixedSelection === undefined) fixedSelection = lanesSelection;
    else assert.equal(lanesSelection, fixedSelection, "Load levels used different cases");
    for (const arm of arms) {
      const rows = receipts.filter(row => row.arm === arm), meter = energy.paired[arm];
      const idMap = rows.map(row => [row.id, row.family, row.referenceSteps]).sort(([left], [right]) => left.localeCompare(right, "en"));
      assert(rows.length === chosen.cases && new Set(rows.map(row => row.id)).size === rows.length);
      if (!fixedCaseMap) fixedCaseMap = idMap;
      else assert.deepEqual(idMap, fixedCaseMap, "Unmatched calibration case IDs or task families");
      const stats = basic(rows);
      assert(meter.attempted === rows.length && meter.exact === stats.exact && meter.seconds > 0 && meter.joules >= 0 &&
        isDeepStrictEqual(identities(meter), hardware), "Board measurement does not match the cohort");
      const families = Object.fromEntries(Object.entries(Object.groupBy(rows, row => row.family)).map(([family, group]) => [family, basic(group)]));
      assert.deepEqual(Object.fromEntries(Object.entries(families).map(([family, stats]) => [family, stats.attempted])), chosen.families);
      candidates.push({ arm, lanes, fullExact: current.arms[arm].exact, ...stats, gpuWh: meter.joules / 3600,
        joulesPerExact: stats.exact ? meter.joules / stats.exact : null, secondsPerExact: stats.exact ? meter.seconds / stats.exact : null,
        exactPerMinute: stats.exact * 60 / meter.seconds, families });
    }
  }
  results[domain] = { manifestHash: current.header.manifestHash, sampleHash: chosen.calibrationManifestHash, candidates, transitions, ...rankSettings(candidates) };
}

const format = (number, digits = 2) => number === null ? "n/a" : number.toFixed(digits);
const describe = item => item ? item.arm + " @ " + item.lanes : "No all-exact setting";
const rendered = ["# Code Workflow v10: operating trade-offs", "",
  "This load screen uses the same fixed cases for all modes at 2, 4 and 8 concurrent clients. Inputs were selected by hash in family round-robin order before measuring, not by whether they succeeded.", "",
  "| Domain | Balanced setting | Non-dominated settings | Worst ratio vs best observed metric |",
  "|---|---|---|---:|"];
for (const [domain, data] of Object.entries(results)) {
  rendered.push("| " + domain + " | " + describe(data.balanced) + " | " + (data.frontier.map(describe).join(", ") || "None") + " | " +
    format(data.balanced?.worstRatio ?? null) + " |");
}
rendered.push("", "An eligible setting must have all 1,000 full-run cases exact for its mode at eight clients, and every sampled case exact and fully metered at the proposed load. The Pareto frontier minimizes p95, input tokens/case, output tokens/case, board joules/exact, and seconds/exact. The balanced point minimizes the worst ratio to the best observed value on any of those five metrics. Equal scores prefer lower concurrency. This is a declared preference, not a universal optimum.", "");
for (const [domain, data] of Object.entries(results)) {
  rendered.push("## " + domain, "", "| Mode | Clients | Full exact | Sample exact | P50 (s) | P95 (s) | Input / case | Output / case | GPU Wh | J / exact | Exact / min |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|");
  for (const setting of data.candidates) rendered.push("| " + [setting.arm, setting.lanes, setting.fullExact + "/1000", setting.exact + "/" + setting.attempted,
    format(setting.p50Ms / 1000), format(setting.p95Ms / 1000), format(setting.promptPerCase, 0), format(setting.completionPerCase, 0),
    format(setting.gpuWh), format(setting.joulesPerExact), format(setting.exactPerMinute)].join(" | ") + " |");
  rendered.push("", "### Historical case transitions", "", "| Mode | Earlier protocol | Family | Matched | Both exact | Repaired | Regressed | Both failed |",
    "|---|---|---|---:|---:|---:|---:|---:|");
  for (const [arm, history] of Object.entries(data.transitions)) for (const [family, group] of Object.entries(history.outcomes)) {
    rendered.push("| " + [arm, history.previousVersion + (history.previousFinished ? "" : " (partial)"), family, group.compared, group.bothExact,
      group.repaired, group.regressed, group.bothFailed].join(" | ") + " |");
  }
  if (!Object.keys(data.transitions).length) rendered.push("| — | No earlier live measurement on identical cases | — | — | — | — | — | — |");
  rendered.push("", "See the companion JSON for latency, tokens, metering and error breakdown by family at each setting.", "");
}
rendered.push("## Limits", "",
  "- This small, family-stratified test is a load screen, not proof of sustained throughput, a production p95, an unseen-domain guarantee, or a full 1,000-case validation at two or four clients.",
  "- Token counters are reported by the API; missing calls are not estimated and block eligibility. Energy is for the GPU boards, not wall power. Board energy is not split into case-family estimates.",
  "- Historical scores compare the same case IDs only, including recorded failures. Different protocol versions are not merged and are not used to select the balanced point.", "");
const result = { complete: true, conditions: full.conditions, gpuModels: hardware.map(([name]) => name), calibration: selection.method, domains: results };
await writeFile(join(values.directory, "equilibrium.json"), JSON.stringify(result, null, 2) + "\n", "utf8");
await writeFile(join(values.directory, "equilibrium.md"), rendered.join("\n"), "utf8");
console.log(JSON.stringify({ complete: true, balanced: Object.fromEntries(domains.map(domain => [domain, results[domain].balanced])) }));
