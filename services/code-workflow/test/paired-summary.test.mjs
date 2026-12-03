import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempDisposable, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { combineTokenBreakdowns, fullyMetered, pairedTokenBreakdown } from "../real-benchmark/token-metrics.mjs";

test("paired report requires every live outcome and meters only exact paired results", async () => {
  await using folder = await mkdtempDisposable(join(tmpdir(), "stratinfer-paired-report-"));
  const script = fileURLToPath(new URL("../real-benchmark/summary.mjs", import.meta.url));
  const path = join(folder.path, "receipts.jsonl");
  const arms = ["workflow", "mcp", "sequential"], rows = [{
    type: "start", version: "artifact-paired-v5", cases: 1000, arms, oracleCases: 1000,
    oracleTools: 36, mcpTools: 36, suiteFingerprint: "a".repeat(64), selectionHash: "b".repeat(64),
  }];
  const cli = () => spawnSync(process.execPath, [script, "--receipts", path], { encoding: "utf8", timeout: 5000 });
  await writeFile(path, JSON.stringify(rows[0]) + "\n");
  assert.notEqual(cli().status, 0);
  for (let index = 0; index < 1000; index++) {
    for (const arm of arms) {
      rows.push({
        id: "case-" + index, arm, source: "fixture", family: "check",
        ok: arm !== "workflow" || index !== 0, outcome: arm !== "workflow" || index !== 0 ? "exact" : "wrong_result", error: "RESULT_MISMATCH",
        modelCalls: 1, meteredCalls: index === 1 ? 0 : 1, toolCalls: 1, toolBytes: 100, toolMs: 2,
        prompt: arm === "workflow" ? 60 : 100, completion: 10, ms: 100,
      });
    }
  }
  rows.push({ type: "finish", outcomes: 3000, sessionSeconds: 12 });
  await writeFile(path, rows.map(value => JSON.stringify(value)).join("\n") + "\n");
  const result = cli();
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.arms.workflow.exact, 999);
  assert.equal(report.comparisons.mcp.bothExact, 999);
  assert.equal(report.comparisons.mcp.bothExactAndFullyMetered, 998);
  assert.equal(report.comparisons.mcp.onlyBaselineExact, 1);
  assert.equal(report.comparisons.mcp.savingPct, 36.364);
  assert.deepEqual(report.comparisons.mcp.tokens.input, { workflow: 59_880, baseline: 99_800, saved: 39_920, savedPercent: 40 });
  assert.deepEqual(report.comparisons.mcp.tokens.output, { workflow: 9980, baseline: 9980, saved: 0, savedPercent: 0 });
});

test("token deltas preserve increases and undefined rates, and aggregate using baseline volume", () => {
  const receipt = (prompt, completion, meteredCalls = 1) => ({ prompt, completion, modelCalls: 1, meteredCalls });
  const first = pairedTokenBreakdown([[receipt(20, 2), receipt(100, 0)]]);
  const second = pairedTokenBreakdown([[receipt(990, 15), receipt(1000, 10)]]);
  assert.deepEqual(first.output, { workflow: 2, baseline: 0, saved: -2, savedPercent: null });
  assert.equal(second.output.savedPercent, -50);
  assert.equal(fullyMetered([receipt(1, 0), receipt(1, 0, 0)]), false);
  const combined = combineTokenBreakdowns([first, second]);
  assert.equal(combined.input.saved, 90);
  assert.equal(combined.input.savedPercent, 9000 / 1100);
  assert.equal(combined.total.saved, 83);
});
