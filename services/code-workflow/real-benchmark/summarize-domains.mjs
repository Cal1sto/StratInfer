import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";

const { values } = parseArgs({ options: { directory: { type: "string" }, write: { type: "boolean" } } });
assert(values.directory, "Set --directory to the measured suite output");
const domains = ["agent", "research", "analysis", "calculation", "os", "security", "coding"];
const arms = ["workflow", "mcp", "sequential"];
const read = (...file) => readFile(join(values.directory, ...file), "utf8").catch(error => {
  if (error.code !== "ENOENT") throw error;
  return null;
});
const status = {}, reports = {};
for (const domain of domains) {
  status[domain] = { exactOracle: JSON.parse(await read(domain, "preflight.json") ?? "null")?.exact ?? null, arms: {} };
  for (const arm of arms) {
    const raw = await read(domain, arm + ".jsonl");
    if (!raw) { status[domain].arms[arm] = { evaluated: 0, exact: 0, done: false }; continue; }
    const rows = raw.slice(0, raw.lastIndexOf("\n") + 1).trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
    const attempts = rows.filter(row => row.id), done = rows.at(-1)?.type === "finish";
    status[domain].arms[arm] = { evaluated: attempts.length, exact: attempts.filter(row => row.ok).length, done };
  }
  const report = JSON.parse(await read(domain, "comparison.json") ?? "null");
  if (report) reports[domain] = report;
}
const complete = Object.keys(reports).length === domains.length;
if (!values.write) {
  console.log(JSON.stringify({ complete, finishedDomains: Object.keys(reports), domains: status }, null, 2));
} else {
  assert(complete, "A cross-domain report needs seven completed comparisons");
  const conditions = header => Object.fromEntries(["version", "model", "lanes", "maxCompletion", "maxTurns", "caseTimeoutMs", "workflowCache", "suiteFingerprint", "oracleTools",
    "promptFingerprint", "sequentialPromptFingerprint", "experimentalDesign"].map(key => [key, header[key]]));
  const baseline = conditions(reports.agent.header);
  const manifests = new Set(), outcomeTotal = domains.length * arms.length * 1000;
  const gpuIdentity = energy => energy.devices.map(({ name, uuid }) => [name, uuid]).sort();
  const hardware = gpuIdentity(reports.agent.energy.paired.workflow);
  for (const [domain, report] of Object.entries(reports)) {
    const { header } = report;
    assert(header.domain === domain && ["artifact-paired-v6", "artifact-paired-v10", "artifact-paired-v12", "artifact-paired-v13"].includes(header.version) && header.cases === 1000 &&
      header.workflowCache === false && header.experimentalDesign === "one arm at a time" && isDeepStrictEqual(baseline, conditions(header)) &&
      report.footer.outcomes === 3000 && arms.every(arm => status[domain].arms[arm].done && status[domain].arms[arm].evaluated === 1000 &&
      status[domain].arms[arm].exact === report.arms[arm].exact && report.energy?.paired?.[arm]?.attempted === 1000 &&
      isDeepStrictEqual(hardware, gpuIdentity(report.energy.paired[arm]))), "Incomplete or incomparable domain: " + domain);
    assert(!manifests.has(header.manifestHash), "Duplicate domain cohort");
    manifests.add(header.manifestHash);
  }
  const label = { agent: "Planning agent", research: "Bibliographic screening", analysis: "Data analysis", calculation: "Fixed-point calculation",
    os: "OS package inventory", security: "Defensive patch triage", coding: "Read-only code audit" };
  const round = (number, digits = 2) => number === null ? "n/a" : Number(number.toFixed(digits));
  const accuracyGate = Object.fromEntries(domains.map(domain => [domain, arms.every(arm => reports[domain].arms[arm].exact === 1000)]));
  const lines = ["# Code Workflow: seven-domain evaluation", "", `${outcomeTotal.toLocaleString("en-GB")} live outcomes: 1,000 cases per domain, each run through Workflow, MCP STDIO and sequential Qwen.`, "",
    `Protocol: ${baseline.version}; ${baseline.lanes} concurrent clients; same model identifier, code, and measured GPU boards.`, "",
    "| Domain | Mode | Exact / 1,000 | P50 (s) | P95 (s) | Reported input | Reported output | GPU (Wh) | Tokens saved vs mode¹ |",
    "|---|---|---:|---:|---:|---:|---:|---:|---:|"];
  for (const [domain, result] of Object.entries(reports)) for (const arm of arms) {
    const stats = result.arms[arm], energy = result.energy.paired[arm];
    const savings = arm === "workflow" ? "—" : round(result.comparisons[arm].savingPct) + "%";
    lines.push(`| ${label[domain]} | ${arm} | ${stats.exact} | ${round(stats.p50Ms / 1000)} | ${round(stats.p95Ms / 1000)} | ${stats.promptTokensReported} | ${stats.completionTokensReported} | ${round(energy.wh)} | ${savings} |`);
  }
  lines.push("", "¹ Token savings are paired on exact, fully metered answers; accuracy and board energy count failures. Energy excludes CPU, RAM and wall-power losses.", "",
    "These are domain slices from frozen public data, not live search, arbitrary OS administration, exploit testing, autonomous development, or sampled production requests.", "");
  await writeFile(join(values.directory, "domain-comparison.json"), JSON.stringify({ complete, liveOutcomes: outcomeTotal, conditions: baseline, accuracyGate, domains: reports }, null, 2) + "\n");
  await writeFile(join(values.directory, "domain-comparison.md"), lines.join("\n"), { encoding: "utf8" });
  console.log(JSON.stringify({ complete, liveOutcomes: outcomeTotal }));
}
