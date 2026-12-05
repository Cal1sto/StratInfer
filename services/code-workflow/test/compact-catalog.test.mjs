import assert from "node:assert/strict";
import test from "node:test";
import { createWorkflow, operation } from "../index.mjs";
import { compactCatalog } from "../compact-catalog.mjs";
import { createPlanner } from "../planner.mjs";
import { compareCatalog } from "../real-benchmark/compare-catalog-releases.mjs";

test("compact catalog retains every operation/recipe signature and delegates repeated policies", async () => {
  const runtime = createWorkflow({ extensions: [
    operation("extension.inspect", "External inspection with a critical provider-specific rule", {
      format: { type: "string", enum: ["brief", "complete"] },
      label: { type: "string", optional: true },
    }, () => null),
  ] });
  const captured = {};
  for (const style of ["full", "compact"]) {
    const planner = createPlanner({ runtime, model: "test-qwen", catalogStyle: style, fetcher: async (url, options) => {
      captured[style] = JSON.parse(options.body);
      return Response.json({ choices: [{ message: { content: '{"r":"math.ratio_file","a":{"path":{"@":"input.path"},"places":2}}' } }],
        usage: { prompt_tokens: 10, completion_tokens: 5 } });
    } });
    const plan = await planner.plan("Preserve the stored scale and return two places", { input: { path: "budget.json" } });
    assert.equal(plan.prepared.recipe, "math.ratio_file");
  }
  const full = captured.full.messages[0].content, compact = captured.compact.messages[0].content;
  assert(compact.startsWith(full.split("Operations:\n")[0]), "Non-catalog planning rules must not change");
  assert.deepEqual(captured.full.messages[1], captured.compact.messages[1], "The input or result contract changed");
  const signatures = prompt => [...prompt.matchAll(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*\([^\n)]*\)/gm)].map(item => item[0]);
  assert.deepEqual(signatures(compact), signatures(full));
  assert.equal(compactCatalog(runtime).catalog.split("\n").length, runtime.catalog().length);
  assert.match(compact, /scale asserts stored operand, never infer from places/);
  assert.match(compact, /Omit optional controls to keep stored policy/);
  assert.match(compact, /extension\.inspect\(format:brief\|complete,label\?:string\) External inspection with a critical provider-specific rule/);
});

test("catalog ablation excludes a failed compact result from savings and rejects changed identity", () => {
  const roles = ["agent", "research", "analysis", "calculation", "os", "security", "coding"];
  const model = "qwen-test";
  const data = Object.fromEntries(roles.map(role => [role, { manifestHash: role }]));
  const domains = roles.flatMap(domain => Array.from({ length: 1_000 }, (_, index) => ({
    domain, id: "artifact-" + index, arm: "workflow", referenceSteps: 1, family: "case-family", source: "source",
    ok: true, prompt: 100, completion: 10, meteredCalls: 1, modelCalls: 1,
  })));
  const baseline = { summary: { conditions: { version: "artifact-paired-v12", promptFingerprint: "full", suiteFingerprint: "old", model }, domains: data }, rows: domains };
  const candidate = { summary: { conditions: { version: "artifact-paired-v13", promptFingerprint: "compact", suiteFingerprint: "new", model }, domains: data },
    rows: domains.map((row, index) => ({ ...row, prompt: 80, ok: index > 0 })) };
  const probe = { pairs: 7, fullInput: 700, compactInput: 560, savedInput: 140, model,
    styles: { full: { systemSha256: "full" }, compact: { systemSha256: "compact" } }, observations: roles.map(role => ({ role })) };
  const outcome = compareCatalog({ before: baseline, after: candidate, probe });
  assert.equal(outcome.aggregate.metered, 6999);
  assert.equal(outcome.aggregate.fullOnly, 1);
  assert.equal(outcome.aggregate.tokens.input.savedPercent, 20);
  assert.equal(outcome.byDomain.agent.exactCompact, 999);
  candidate.rows[0].family = "unrelated-family";
  assert.throws(() => compareCatalog({ before: baseline, after: candidate, probe }), /Mismatched paired workload/);
});
