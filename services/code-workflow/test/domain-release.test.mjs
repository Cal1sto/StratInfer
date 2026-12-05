import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtempDisposable, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import { exportRelease } from "../real-benchmark/export-domain-release.mjs";

test("the release validates all 21,000 outcomes, recalculates pairs, and strips private telemetry", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "workflow-domain-release-"));
  const corpus = join(temp.path, "corpus"), results = join(temp.path, "results"), output = join(temp.path, "public");
  const parents = ["agent", "research", "analysis", "calculation", "os", "security", "coding"];
  const limits = { workflow: 1000, mcp: 700, sequential: 900 };
  const arms = Object.keys(limits);
  const conditions = { version: "artifact-paired-v6", model: "fixture-model", lanes: 8, maxCompletion: 1600, maxTurns: 8,
    caseTimeoutMs: 240_000, workflowCache: false, suiteFingerprint: "a".repeat(64), oracleTools: 42,
    promptFingerprint: "b".repeat(64), sequentialPromptFingerprint: "c".repeat(64), experimentalDesign: "one arm at a time" };
  const append = rows => rows.map(row => JSON.stringify(row)).join("\n") + "\n";
  const final = { complete: true, liveOutcomes: 21_000, conditions, domains: {} };
  for (const domain of parents) {
    const source = domain + "-fixture";
    const entries = Array.from({ length: 1000 }, (unused, index) => ({ id: "artifact-" + String(index + 1).padStart(4, "0"), family: domain + "-slice",
      provenance: { source, origin: "https://example.test/snapshots", revision: "d".repeat(64) }, request: "source text must not be copied" }));
    const manifest = append(entries), manifestHash = createHash("sha256").update(manifest).digest("hex"), selectionHash = "e".repeat(64);
    await mkdir(join(corpus, domain), { recursive: true });
    await mkdir(join(results, domain), { recursive: true });
    await writeFile(join(corpus, domain, "manifest.jsonl"), manifest);
    await writeFile(join(results, domain, "preflight.json"), JSON.stringify({ domain, cases: 1000, manifestHash, selectionHash, mcpTools: 42,
      suiteFingerprint: conditions.suiteFingerprint, faults: [], exact: { workflow: 1000, mcp: 1000, sequential: 1000 } }));
    const energy = { paired: {} };
    const header = { type: "start", cases: 1000, domain, manifestHash, selectionHash, ...conditions };
    for (const arm of arms) {
      const passed = limits[arm];
      const cases = entries.map(({ id, family }, index) => ({ id, family, source, referenceSteps: 2, arm, ok: index < passed,
        outcome: index < passed ? "exact" : "budget_exhausted", error: index < passed ? undefined : "CASE_TIMEOUT",
        ms: index, modelCalls: 1, meteredCalls: 1, prompt: arm === "workflow" ? 10 : 20, completion: 1, toolCalls: 1, toolMs: 0.1,
        toolBytes: 9, diagnostic: "path and GPU-PRIVATE never published" }));
      await writeFile(join(results, domain, arm + ".jsonl"), append([{ ...header, arms: [arm] }, ...cases, { type: "finish", outcomes: 1000 }]));
      energy.paired[arm] = { attempted: 1000, exact: passed, joules: 5000, seconds: 120, idleEstimateJoules: 50,
        devices: [{ name: "NVIDIA GeForce RTX 5090", uuid: "GPU-PRIVATE", joules: 5000, idleEstimateJoules: 50 }] };
    }
    final.domains[domain] = { header, footer: { outcomes: 3000 }, energy };
  }
  const finalPath = join(results, "domain-comparison.json");
  await writeFile(finalPath, JSON.stringify({ ...final, liveOutcomes: 20_999 }));
  await assert.rejects(() => exportRelease({ corpus, results, output }), /complete seven-domain/);
  await assert.rejects(() => readFile(join(output, "code-workflow-v6.md")), { code: "ENOENT" });
  await writeFile(finalPath, JSON.stringify(final));
  await exportRelease({ corpus, results, output });
  const markdown = await readFile(join(output, "code-workflow-v6.md"), "utf8");
  const serialized = await readFile(join(output, "data", "code-workflow-v6-summary.json"), "utf8");
  const summary = JSON.parse(serialized);
  const ledger = gunzipSync(await readFile(join(output, "data", "code-workflow-v6-cases.jsonl.gz"))).toString("utf8");
  assert.match(markdown, /21,000 measured executions/);
  assert.match(markdown, /Fully metered pairs/);
  assert.match(markdown, /Token usage across all domains/);
  assert.equal(summary.totals.workflow.exact, 7000);
  assert.equal(summary.domains.agent.comparisons.mcp.onlyWorkflowExact, 300);
  assert.equal(summary.domains.agent.comparisons.mcp.workflowTokens, 7700);
  assert.equal(summary.domains.agent.comparisons.mcp.tokens.input.saved, 7000);
  assert.equal(summary.domains.agent.comparisons.mcp.tokens.output.saved, 0);
  assert.equal(summary.tokenComparisons.mcp.meteredPairs, 4900);
  assert.equal(summary.tokenComparisons.mcp.tokens.input.saved, 49_000);
  assert.equal(ledger.trimEnd().split("\n").length, 21_000);
  assert.doesNotMatch(serialized + ledger + markdown, /GPU-PRIVATE|source text must not be copied|diagnostic/);

  const v12 = "artifact-paired-v12";
  final.conditions.version = v12;
  for (const domain of parents) final.domains[domain].header.version = v12;
  await writeFile(finalPath, JSON.stringify(final));
  await assert.rejects(() => exportRelease({ corpus, results, output }), { name: "AssertionError" });
  await assert.rejects(() => readFile(join(output, "code-workflow-v12.md")), { code: "ENOENT" });
  for (const domain of parents) for (const arm of arms) {
    const file = join(results, domain, arm + ".jsonl");
    const text = await readFile(file, "utf8");
    await writeFile(file, text.replace("artifact-paired-v6", v12));
  }
  await exportRelease({ corpus, results, output });
  assert.match(await readFile(join(output, "code-workflow-v12.md"), "utf8"), /Code Workflow v12: seven-domain benchmark/);
  const publicV12 = JSON.parse(await readFile(join(output, "data", "code-workflow-v12-summary.json"), "utf8"));
  assert.equal(publicV12.schema, "stratinfer-code-workflow-v12-public-v1");
  assert.equal(publicV12.liveOutcomes, 21_000);
});
